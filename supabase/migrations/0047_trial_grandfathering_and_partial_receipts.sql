-- ============================================================
-- FatureAqui — Migration 0047:
-- 1) Preserve 30-Day Free Trial for Existing Companies (7 Days Only for New Ones)
-- 2) Partial Linked Receipts (`RC` -> `FT`) with Overpayment Guard,
--    Persisted `remaining_balance`, & Active-Receipt Cancellation Lock
-- ============================================================

-- ------------------------------------------------------------
-- 1. Grandfather Existing Companies on 30-Day Free Trial
-- ------------------------------------------------------------
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS trial_days_override INTEGER;

-- All companies already registered on the platform retain 30 days of free trial
UPDATE public.companies
SET trial_days_override = 30
WHERE trial_days_override IS NULL;

CREATE OR REPLACE FUNCTION public.tr_fn_set_new_company_trial_days()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_default_days INT;
BEGIN
  IF NEW.trial_days_override IS NULL THEN
    SELECT trial_days INTO v_default_days
    FROM public.system_settings
    WHERE id = '00000000-0000-0000-0000-000000000001'
    LIMIT 1;

    NEW.trial_days_override := GREATEST(0, COALESCE(v_default_days, 7));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_01_set_new_company_trial_days ON public.companies;
CREATE TRIGGER tr_01_set_new_company_trial_days
  BEFORE INSERT ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.tr_fn_set_new_company_trial_days();

CREATE OR REPLACE FUNCTION public.tr_fn_guard_company_trial_override()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.trial_days_override IS DISTINCT FROM OLD.trial_days_override THEN
    IF NOT public.is_current_request_admin() THEN
      RAISE EXCEPTION 'Apenas o administrador da plataforma pode alterar a duração do teste gratuito.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_02_guard_company_trial_override ON public.companies;
CREATE TRIGGER tr_02_guard_company_trial_override
  BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.tr_fn_guard_company_trial_override();

-- Update check_document_limits() to evaluate each company's own trial_days_override first
CREATE OR REPLACE FUNCTION public.check_document_limits()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_company_created_at TIMESTAMPTZ;
  v_company_trial_days INT;
  v_plan_type TEXT;
  v_sub_status TEXT;
  v_valid_until TIMESTAMPTZ;

  v_free_plan_docs_limit INT;
  v_settings_trial_days INT;
  v_effective_trial_days INT;
  v_maintenance_mode BOOLEAN;

  v_days_since_reg INT;
  v_docs_this_month INT;
  v_start_of_month DATE;
  v_end_of_month DATE;
BEGIN
  IF public.is_current_request_admin() THEN
    RETURN NEW;
  END IF;

  SELECT user_id, created_at, trial_days_override
  INTO v_user_id, v_company_created_at, v_company_trial_days
  FROM public.companies
  WHERE id = NEW.company_id;

  SELECT free_plan_docs_limit, trial_days, maintenance_mode
  INTO v_free_plan_docs_limit, v_settings_trial_days, v_maintenance_mode
  FROM public.system_settings
  WHERE id = '00000000-0000-0000-0000-000000000001';

  IF v_maintenance_mode THEN
    RAISE EXCEPTION 'O sistema encontra-se em manutenção.';
  END IF;

  SELECT LOWER(COALESCE(plan_type, 'free')), LOWER(COALESCE(status, '')), valid_until
  INTO v_plan_type, v_sub_status, v_valid_until
  FROM public.subscriptions WHERE user_id = v_user_id;

  IF v_plan_type IN ('pro', 'business')
     AND v_sub_status IN ('ativo', 'active')
     AND v_valid_until IS NOT NULL
     AND v_valid_until > NOW() THEN
    RETURN NEW;
  END IF;

  v_days_since_reg := FLOOR(EXTRACT(EPOCH FROM (NOW() - v_company_created_at)) / 86400);
  v_effective_trial_days := COALESCE(v_company_trial_days, v_settings_trial_days, 7);

  IF v_days_since_reg > v_effective_trial_days THEN
    RAISE EXCEPTION 'O seu período de teste gratuito de % dias expirou. Ative o Plano Pro ou Business.', v_effective_trial_days;
  END IF;

  v_start_of_month := date_trunc('month', NOW())::DATE;
  v_end_of_month := (date_trunc('month', NOW()) + interval '1 month' - interval '1 day')::DATE;

  SELECT COUNT(*) INTO v_docs_this_month
  FROM public.documents
  WHERE company_id = NEW.company_id
    AND date >= v_start_of_month
    AND date <= v_end_of_month;

  IF COALESCE(v_free_plan_docs_limit, 0) > 0 AND v_docs_this_month >= v_free_plan_docs_limit THEN
    RAISE EXCEPTION 'Atingiu o limite de % documentos gratuitos deste mês. Faça upgrade para o Plano Pro ou Business.', v_free_plan_docs_limit;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_company_trial_days(
  p_company_id UUID,
  p_trial_days INTEGER
)
RETURNS public.companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company public.companies%ROWTYPE;
BEGIN
  IF NOT public.is_current_request_admin() THEN
    RAISE EXCEPTION 'Apenas o Super Admin pode alterar a duração do teste gratuito.';
  END IF;

  UPDATE public.companies
  SET trial_days_override = GREATEST(0, COALESCE(p_trial_days, 7)),
      updated_at = NOW()
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  IF v_company.id IS NULL THEN
    RAISE EXCEPTION 'Empresa não encontrada.';
  END IF;

  RETURN v_company;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_set_company_trial_days(UUID, INTEGER) TO authenticated;

-- ------------------------------------------------------------
-- 2. Partial Receipt Balance Tracking & Origin Invoice Protection
-- ------------------------------------------------------------
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS referenced_invoice_total DECIMAL(12, 2),
  ADD COLUMN IF NOT EXISTS previous_paid_amount DECIMAL(12, 2),
  ADD COLUMN IF NOT EXISTS remaining_balance DECIMAL(12, 2);

CREATE OR REPLACE FUNCTION public.tr_fn_validate_linked_receipt()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ref TEXT := NULLIF(TRIM(COALESCE(NEW.reference_invoice, '')), '');
  v_ft public.documents%ROWTYPE;
  v_nc_total DECIMAL(12, 2) := 0;
  v_nd_total DECIMAL(12, 2) := 0;
  v_prev_paid DECIMAL(12, 2) := 0;
  v_net_total DECIMAL(12, 2) := 0;
  v_open_balance DECIMAL(12, 2) := 0;
  v_pay_now DECIMAL(12, 2) := 0;
BEGIN
  -- Block canceling an FT while active non-canceled receipts still point to it
  IF TG_OP = 'UPDATE'
     AND OLD.type = 'FT'
     AND OLD.status <> 'cancelado'
     AND NEW.status = 'cancelado' THEN
    IF EXISTS (
      SELECT 1
      FROM public.documents d
      WHERE d.company_id = OLD.company_id
        AND d.type = 'RC'
        AND d.reference_invoice = OLD.number
        AND d.status NOT IN ('rascunho', 'cancelado')
    ) THEN
      RAISE EXCEPTION 'Existem recibos ativos associados a esta fatura (%). Anule primeiro os recibos emitidos antes de anular a fatura.', OLD.number;
    END IF;
    RETURN NEW;
  END IF;

  -- Enforce partial/remaining balance math ONLY for Receipts linked to an invoice/sale
  IF NEW.type = 'RC' AND v_ref IS NOT NULL AND COALESCE(NEW.status, 'emitido') <> 'cancelado' THEN
    SELECT * INTO v_ft
    FROM public.documents
    WHERE company_id = NEW.company_id
      AND number = v_ref
      AND type IN ('FT', 'VD')
    LIMIT 1;

    IF v_ft.id IS NULL OR v_ft.status IN ('rascunho', 'cancelado') THEN
      RAISE EXCEPTION 'O documento de origem (%) não existe ou não está ativo.', v_ref;
    END IF;

    IF v_ft.type = 'FT' THEN
      SELECT
        COALESCE(SUM(CASE WHEN type = 'RC' THEN COALESCE(NULLIF(amount_paid, 0), total) ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN type = 'NC' THEN total ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN type = 'ND' THEN total ELSE 0 END), 0)
      INTO v_prev_paid, v_nc_total, v_nd_total
      FROM public.documents
      WHERE company_id = NEW.company_id
        AND reference_invoice = v_ft.number
        AND status NOT IN ('rascunho', 'cancelado')
        AND (TG_OP = 'INSERT' OR id <> NEW.id);

      v_net_total := GREATEST(0, ROUND((COALESCE(v_ft.total, 0) + v_nd_total - v_nc_total)::numeric, 2));
      v_open_balance := GREATEST(0, ROUND((v_net_total - v_prev_paid)::numeric, 2));
    ELSE
      v_net_total := GREATEST(0, ROUND(COALESCE(v_ft.total, 0)::numeric, 2));
      v_prev_paid := 0;
      v_open_balance := v_net_total;
    END IF;

    v_pay_now := ROUND(COALESCE(NULLIF(NEW.amount_paid, 0), NEW.total, 0)::numeric, 2);
    IF v_pay_now <= 0 THEN
      RAISE EXCEPTION 'O valor pago neste recibo deve ser superior a zero.';
    END IF;

    IF v_open_balance <= 0.01 THEN
      RAISE EXCEPTION 'A fatura % já se encontra totalmente liquidada (saldo restante: 0,00 MT).', v_ref;
    END IF;

    IF v_pay_now > (v_open_balance + 0.01) THEN
      RAISE EXCEPTION 'O valor pago (% MT) ultrapassa o saldo remanescente da fatura % (% MT).', v_pay_now, v_ref, v_open_balance;
    END IF;

    NEW.total := v_pay_now;
    NEW.amount_paid := v_pay_now;
    NEW.invoice_number := v_ft.number;
    NEW.invoice_date := COALESCE(NEW.reference_date, v_ft.date);
    NEW.payment_date := COALESCE(NEW.payment_date, NEW.date);
    NEW.referenced_invoice_total := v_net_total;
    NEW.previous_paid_amount := ROUND(v_prev_paid::numeric, 2);
    NEW.remaining_balance := GREATEST(0, ROUND((v_open_balance - v_pay_now)::numeric, 2));
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_01_validate_linked_receipt ON public.documents;
CREATE TRIGGER tr_01_validate_linked_receipt
  BEFORE INSERT OR UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.tr_fn_validate_linked_receipt();

-- Keep recalculate_referenced_invoice_status aligned with amount_paid/total
CREATE OR REPLACE FUNCTION public.recalculate_referenced_invoice_status(
  p_company_id UUID,
  p_invoice_number TEXT
) RETURNS VOID AS $$
DECLARE
  v_ft RECORD;
  v_rc_total NUMERIC(12, 2) := 0;
  v_nc_total NUMERIC(12, 2) := 0;
  v_nd_total NUMERIC(12, 2) := 0;
  v_net_total NUMERIC(12, 2) := 0;
  v_next_status TEXT;
BEGIN
  IF p_company_id IS NULL OR p_invoice_number IS NULL OR BTRIM(p_invoice_number) = '' THEN
    RETURN;
  END IF;

  SELECT id, total, status
  INTO v_ft
  FROM public.documents
  WHERE company_id = p_company_id
    AND type = 'FT'
    AND number = p_invoice_number
  LIMIT 1;

  IF NOT FOUND OR v_ft.status IN ('rascunho', 'cancelado') THEN
    RETURN;
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN type = 'RC' THEN COALESCE(NULLIF(amount_paid, 0), total) ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN type = 'NC' THEN total ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN type = 'ND' THEN total ELSE 0 END), 0)
  INTO v_rc_total, v_nc_total, v_nd_total
  FROM public.documents
  WHERE company_id = p_company_id
    AND reference_invoice = p_invoice_number
    AND status NOT IN ('rascunho', 'cancelado');

  v_net_total := GREATEST(0, COALESCE(v_ft.total, 0) + v_nd_total - v_nc_total);

  IF v_rc_total >= (v_net_total - 0.01) AND (v_rc_total > 0 OR v_nc_total >= COALESCE(v_ft.total, 0)) THEN
    v_next_status := 'pago';
  ELSIF v_rc_total > 0.01 THEN
    v_next_status := 'parcial';
  ELSE
    v_next_status := 'emitido';
  END IF;

  IF v_ft.status IS DISTINCT FROM v_next_status THEN
    PERFORM set_config('app.syncing_invoice_status', 'true', true);
    UPDATE public.documents
    SET status = v_next_status,
        updated_at = NOW()
    WHERE id = v_ft.id;
    PERFORM set_config('app.syncing_invoice_status', 'false', true);
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
