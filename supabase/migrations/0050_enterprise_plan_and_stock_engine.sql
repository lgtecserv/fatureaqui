-- ============================================================
-- FatureAqui — Migration 0050:
-- 1) Enterprise Plan (5.000 MT/mês) — Multi-Warehouse & Stock Management
-- 2) Atomic Stock & Warehouse Engine (Deduction on FT/VD, Auto-Reversal on Cancel/NC)
--    Strictly applies ONLY to Products (`type = 'produto'`), never Services.
-- ============================================================

-- 1. Extend system_settings for Enterprise Plan
ALTER TABLE public.system_settings
  ADD COLUMN IF NOT EXISTS enterprise_price DECIMAL(10, 2) NOT NULL DEFAULT 5000.00,
  ADD COLUMN IF NOT EXISTS enterprise_plan_name TEXT NOT NULL DEFAULT 'Plano Enterprise',
  ADD COLUMN IF NOT EXISTS enterprise_plan_description TEXT NOT NULL DEFAULT 'Gestão total: tudo do Business + Controlo Profissional de Stock, Multi-Armazém, Transferências e Abate Automático na Faturação.',
  ADD COLUMN IF NOT EXISTS enterprise_plan_features JSONB NOT NULL DEFAULT '[
    "Tudo incluído nos Planos Pro e Business",
    "Gestão completa de múltiplos armazéns",
    "Controlo profissional de stock de produtos em tempo real",
    "Abate automático de stock ao emitir Faturas (FT) e Vendas (VD)",
    "Reposição automática ao anular faturas ou emitir Notas de Crédito",
    "Transferências atómicas entre armazéns e alertas de stock mínimo",
    "Histórico auditável (Kardex) de entradas, saídas e ajustes"
  ]'::jsonb;

-- 2. Extend subscriptions for Enterprise Plan, CHECK constraints, Security Trigger, Admin RPCs & Storage RLS
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS has_ever_activated_enterprise BOOLEAN NOT NULL DEFAULT false;

-- Allow 'enterprise' in plan_type and requested_plan_type constraints
ALTER TABLE public.subscriptions
  DROP CONSTRAINT IF EXISTS chk_subscriptions_plan_type;
ALTER TABLE public.subscriptions
  ADD CONSTRAINT chk_subscriptions_plan_type
  CHECK (plan_type IN ('free', 'pro', 'business', 'enterprise'));

ALTER TABLE public.subscriptions
  DROP CONSTRAINT IF EXISTS chk_subscriptions_requested_plan_type;
ALTER TABLE public.subscriptions
  ADD CONSTRAINT chk_subscriptions_requested_plan_type
  CHECK (
    requested_plan_type IS NULL
    OR requested_plan_type IN ('pro', 'business', 'enterprise')
  );

-- Ensure authenticated users can insert/update their own subscription upgrade requests (trigger guards tampering)
DROP POLICY IF EXISTS "Users can insert their own subscription" ON public.subscriptions;
CREATE POLICY "Users can insert their own subscription" ON public.subscriptions
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own subscription" ON public.subscriptions;
CREATE POLICY "Users can update their own subscription" ON public.subscriptions
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Ensure authenticated users can upload, view and update payment receipts in 'receipts' bucket
DROP POLICY IF EXISTS "Users can view subscription receipts" ON storage.objects;
CREATE POLICY "Users can view subscription receipts" ON storage.objects
  FOR SELECT
  TO authenticated
  USING (bucket_id = 'receipts');

DROP POLICY IF EXISTS "Users can upload own subscription receipts" ON storage.objects;
CREATE POLICY "Users can upload own subscription receipts" ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'receipts'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can update own subscription receipts" ON storage.objects;
CREATE POLICY "Users can update own subscription receipts" ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'receipts'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'receipts'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Update check_subscription_security() to support 'enterprise' safely
CREATE OR REPLACE FUNCTION public.check_subscription_security()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin BOOLEAN := public.is_current_request_admin();
  v_old_plan TEXT := 'free';
  v_new_plan TEXT := LOWER(TRIM(COALESCE(NEW.plan_type, 'free')));
  v_old_status TEXT := '';
  v_new_status TEXT := LOWER(TRIM(COALESCE(NEW.status, 'pendente')));
  v_req_plan TEXT := LOWER(TRIM(COALESCE(NEW.requested_plan_type, '')));
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_old_plan := LOWER(TRIM(COALESCE(OLD.plan_type, 'free')));
    v_old_status := LOWER(TRIM(COALESCE(OLD.status, '')));
  END IF;

  NEW.plan_type := v_new_plan;
  IF NEW.requested_plan_type IS NOT NULL THEN
    NEW.requested_plan_type := NULLIF(LOWER(TRIM(NEW.requested_plan_type)), '');
  END IF;

  IF NOT v_is_admin THEN
    IF TG_OP = 'INSERT' THEN
      NEW.valid_until := NULL;
      NEW.legacy_full_access_until := NULL;
      NEW.has_ever_activated_business := false;
      NEW.has_ever_activated_enterprise := false;
      IF v_new_plan IN ('pro', 'business', 'enterprise') AND v_new_status IN ('ativo', 'active') THEN
        RAISE EXCEPTION 'Acesso negado: não pode ativar um plano pago sem aprovação do administrador.';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.valid_until IS DISTINCT FROM OLD.valid_until THEN
        RAISE EXCEPTION 'Acesso negado: utilizadores não podem alterar a validade da subscrição.';
      END IF;

      IF NEW.legacy_full_access_until IS DISTINCT FROM OLD.legacy_full_access_until THEN
        RAISE EXCEPTION 'Acesso negado: utilizadores não podem alterar o período de acesso legado.';
      END IF;

      -- Enterprise anti-downgrade guard
      IF (v_old_plan = 'enterprise' AND (v_old_status IN ('ativo', 'active') OR COALESCE(OLD.has_ever_activated_enterprise, false))) THEN
        IF v_new_plan <> 'enterprise' OR v_req_plan IN ('pro', 'business') THEN
          RAISE EXCEPTION 'Margem de segurança: empresas no Plano Enterprise não podem regressar para planos inferiores.';
        END IF;
      END IF;

      -- Business anti-downgrade guard (still allows upgrading to Enterprise!)
      IF (v_old_plan = 'business' AND (v_old_status IN ('ativo', 'active') OR COALESCE(OLD.has_ever_activated_business, false))) THEN
        IF v_new_plan = 'pro' OR v_req_plan = 'pro' THEN
          RAISE EXCEPTION 'Margem de segurança: empresas no Plano Business não podem regressar ao Plano Pro.';
        END IF;
      END IF;

      NEW.has_ever_activated_business := COALESCE(OLD.has_ever_activated_business, false);
      NEW.has_ever_activated_enterprise := COALESCE(OLD.has_ever_activated_enterprise, false);

      IF v_new_status IN ('ativo', 'active') THEN
        IF NOT (
          v_old_status IN ('ativo', 'active')
          AND OLD.valid_until IS NOT NULL
          AND OLD.valid_until > NOW()
          AND v_new_plan = v_old_plan
        ) THEN
          RAISE EXCEPTION 'Acesso negado: não pode ativar um plano pago sem aprovação do administrador.';
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Update Admin approval & assignment RPCs to support 'enterprise'
CREATE OR REPLACE FUNCTION public.admin_process_subscription_request(
  p_subscription_id UUID,
  p_decision TEXT,
  p_target_plan TEXT DEFAULT NULL,
  p_days INTEGER DEFAULT 30
)
RETURNS public.subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub public.subscriptions%ROWTYPE;
  v_decision TEXT := LOWER(TRIM(COALESCE(p_decision, '')));
  v_plan TEXT;
  v_days INT := GREATEST(1, COALESCE(p_days, 30));
  v_was_active BOOLEAN;
  v_base_until TIMESTAMPTZ;
BEGIN
  IF NOT public.is_current_request_admin() THEN
    RAISE EXCEPTION 'Acesso negado: apenas o Super Admin pode aprovar ou rejeitar subscrições.';
  END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE id = p_subscription_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscrição não encontrada.';
  END IF;

  v_was_active := (
    LOWER(COALESCE(v_sub.status, '')) IN ('ativo', 'active')
    AND v_sub.valid_until IS NOT NULL
    AND v_sub.valid_until > NOW()
  );

  IF v_decision = 'approve' THEN
    v_plan := LOWER(TRIM(COALESCE(
      NULLIF(p_target_plan, ''),
      NULLIF(v_sub.requested_plan_type, ''),
      CASE WHEN LOWER(COALESCE(v_sub.plan_type, '')) IN ('pro', 'business', 'enterprise') THEN LOWER(v_sub.plan_type) ELSE 'pro' END
    )));

    IF v_plan NOT IN ('pro', 'business', 'enterprise') THEN
      v_plan := 'pro';
    END IF;

    IF v_was_active AND LOWER(COALESCE(v_sub.plan_type, '')) = v_plan THEN
      v_base_until := v_sub.valid_until;
    ELSE
      v_base_until := NOW();
    END IF;

    UPDATE public.subscriptions
    SET
      plan_type = v_plan,
      status = 'ativo',
      valid_until = v_base_until + make_interval(days => v_days),
      has_ever_activated_business = CASE
        WHEN v_plan IN ('business', 'enterprise') THEN true
        ELSE COALESCE(v_sub.has_ever_activated_business, false)
      END,
      has_ever_activated_enterprise = CASE
        WHEN v_plan = 'enterprise' THEN true
        ELSE COALESCE(v_sub.has_ever_activated_enterprise, false)
      END,
      requested_plan_type = NULL,
      pending_receipt_url = NULL,
      pending_notes = NULL,
      pending_requested_at = NULL,
      legacy_full_access_until = CASE
        WHEN v_plan IN ('business', 'enterprise') THEN NULL
        ELSE v_sub.legacy_full_access_until
      END,
      updated_at = NOW()
    WHERE id = v_sub.id
    RETURNING * INTO v_sub;

    RETURN v_sub;
  ELSIF v_decision = 'reject' THEN
    UPDATE public.subscriptions
    SET
      plan_type = CASE WHEN v_was_active THEN v_sub.plan_type ELSE 'free' END,
      status = CASE WHEN v_was_active THEN v_sub.status ELSE 'rejected' END,
      requested_plan_type = NULL,
      pending_receipt_url = NULL,
      pending_notes = NULL,
      pending_requested_at = NULL,
      last_rejection_at = NOW(),
      updated_at = NOW()
    WHERE id = v_sub.id
    RETURNING * INTO v_sub;

    RETURN v_sub;
  ELSE
    RAISE EXCEPTION 'Decisão inválida: %. Utilize approve ou reject.', p_decision;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_company_plan(
  p_company_user_id UUID,
  p_plan_type TEXT,
  p_days INTEGER DEFAULT 30
)
RETURNS public.subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan TEXT := LOWER(TRIM(COALESCE(p_plan_type, 'free')));
  v_days INT := GREATEST(1, COALESCE(p_days, 30));
  v_sub public.subscriptions%ROWTYPE;
BEGIN
  IF NOT public.is_current_request_admin() THEN
    RAISE EXCEPTION 'Acesso negado: apenas o Super Admin pode ajustar planos manualmente.';
  END IF;

  IF v_plan NOT IN ('free', 'pro', 'business', 'enterprise') THEN
    RAISE EXCEPTION 'Plano inválido: %', p_plan_type;
  END IF;

  INSERT INTO public.subscriptions (
    user_id,
    plan_type,
    status,
    valid_until,
    has_ever_activated_business,
    has_ever_activated_enterprise,
    requested_plan_type,
    pending_receipt_url,
    pending_notes,
    pending_requested_at,
    legacy_full_access_until,
    updated_at
  )
  VALUES (
    p_company_user_id,
    v_plan,
    CASE WHEN v_plan = 'free' THEN 'expired' ELSE 'ativo' END,
    CASE WHEN v_plan = 'free' THEN NOW() ELSE NOW() + make_interval(days => v_days) END,
    (v_plan IN ('business', 'enterprise')),
    (v_plan = 'enterprise'),
    NULL,
    NULL,
    NULL,
    NULL,
    NULL,
    NOW()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    plan_type = EXCLUDED.plan_type,
    status = EXCLUDED.status,
    valid_until = EXCLUDED.valid_until,
    has_ever_activated_business = (EXCLUDED.plan_type IN ('business', 'enterprise')),
    has_ever_activated_enterprise = (EXCLUDED.plan_type = 'enterprise'),
    requested_plan_type = NULL,
    pending_receipt_url = NULL,
    pending_notes = NULL,
    pending_requested_at = NULL,
    legacy_full_access_until = CASE
      WHEN EXCLUDED.plan_type IN ('business', 'enterprise', 'free') THEN NULL
      ELSE public.subscriptions.legacy_full_access_until
    END,
    updated_at = NOW()
  RETURNING * INTO v_sub;

  RETURN v_sub;
END;
$$;

-- Update check_document_limits() to recognize 'enterprise' as an active unlimited tier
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

  IF v_plan_type IN ('pro', 'business', 'enterprise')
     AND v_sub_status IN ('ativo', 'active')
     AND v_valid_until IS NOT NULL
     AND v_valid_until > NOW() THEN
    RETURN NEW;
  END IF;

  v_days_since_reg := FLOOR(EXTRACT(EPOCH FROM (NOW() - v_company_created_at)) / 86400);
  v_effective_trial_days := COALESCE(v_company_trial_days, v_settings_trial_days, 7);

  IF v_days_since_reg > v_effective_trial_days THEN
    RAISE EXCEPTION 'O seu período de teste gratuito de % dias expirou. Ative o Plano Pro, Business ou Enterprise.', v_effective_trial_days;
  END IF;

  v_start_of_month := date_trunc('month', NOW())::DATE;
  v_end_of_month := (date_trunc('month', NOW()) + interval '1 month' - interval '1 day')::DATE;

  SELECT COUNT(*) INTO v_docs_this_month
  FROM public.documents
  WHERE company_id = NEW.company_id
    AND date >= v_start_of_month
    AND date <= v_end_of_month;

  IF COALESCE(v_free_plan_docs_limit, 0) > 0 AND v_docs_this_month >= v_free_plan_docs_limit THEN
    RAISE EXCEPTION 'Atingiu o limite de % documentos gratuitos deste mês. Faça upgrade para um plano pago.', v_free_plan_docs_limit;
  END IF;

  RETURN NEW;
END;
$$;

-- 3. Company stock setting & professional Warehouse metadata
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS block_sale_without_stock BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.warehouses
  ADD COLUMN IF NOT EXISTS code TEXT,
  ADD COLUMN IF NOT EXISTS manager_name TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'principal',
  ADD COLUMN IF NOT EXISTS notes TEXT;

CREATE INDEX IF NOT EXISTS idx_stock_inventory_company_warehouse
  ON public.stock_inventory (company_id, warehouse_id);

CREATE INDEX IF NOT EXISTS idx_stock_movements_company_created
  ON public.stock_movements (company_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_movements_ref_doc
  ON public.stock_movements (reference_doc_id, reference_doc_type)
  WHERE reference_doc_id IS NOT NULL;

-- 4. Fix & Harden process_invoice_stock(p_document_id):
--    - Idempotent (never deducts twice for the same document)
--    - Strictly deducts ONLY `type = 'produto'` (never `servico`)
--    - Fixes the historical sign bug (`quantity - EXCLUDED.quantity` was adding!)
CREATE OR REPLACE FUNCTION public.process_invoice_stock(
  p_document_id UUID
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc RECORD;
  v_item RECORD;
  v_inv_id UUID;
BEGIN
  SELECT id, company_id, warehouse_id, status, type, number
  INTO v_doc
  FROM public.documents
  WHERE id = p_document_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Only deduct stock for emitted FT, VD, FR or GR with an assigned warehouse
  IF v_doc.status <> 'emitido' OR v_doc.type NOT IN ('FT', 'VD', 'FR', 'GR') OR v_doc.warehouse_id IS NULL THEN
    RETURN;
  END IF;

  -- Idempotency check: skip if already deducted
  IF EXISTS (
    SELECT 1 FROM public.stock_movements
    WHERE reference_doc_id = v_doc.id
      AND reference_doc_type = 'invoice'
  ) THEN
    RETURN;
  END IF;

  FOR v_item IN
    SELECT di.variant_id, di.quantity, p.type AS product_type
    FROM public.document_items di
    JOIN public.product_variants pv ON pv.id = di.variant_id
    JOIN public.products p ON p.id = pv.product_id
    WHERE di.document_id = v_doc.id
      AND di.variant_id IS NOT NULL
      AND LOWER(COALESCE(p.type, di.type, 'produto')) = 'produto'
      AND COALESCE(di.quantity, 0) > 0
  LOOP
    SELECT id INTO v_inv_id
    FROM public.stock_inventory
    WHERE warehouse_id = v_doc.warehouse_id
      AND variant_id = v_item.variant_id
    ORDER BY last_updated_at DESC
    LIMIT 1;

    IF v_inv_id IS NOT NULL THEN
      UPDATE public.stock_inventory
      SET quantity = quantity - v_item.quantity,
          last_updated_at = NOW()
      WHERE id = v_inv_id;
    ELSE
      INSERT INTO public.stock_inventory (company_id, warehouse_id, variant_id, quantity, last_updated_at)
      VALUES (v_doc.company_id, v_doc.warehouse_id, v_item.variant_id, -v_item.quantity, NOW());
    END IF;

    INSERT INTO public.stock_movements (
      company_id, variant_id, from_warehouse_id, to_warehouse_id, type, quantity, reference_doc_type, reference_doc_id, notes
    ) VALUES (
      v_doc.company_id, v_item.variant_id, v_doc.warehouse_id, NULL, 'OUT', v_item.quantity, 'invoice', v_doc.id,
      format('Saída automática · %s', COALESCE(v_doc.number, v_doc.type))
    );
  END LOOP;
END;
$$;

-- 5. Automatic Stock Reversal when an FT/VD/GR is cancelled
CREATE OR REPLACE FUNCTION public.reverse_invoice_stock(
  p_document_id UUID,
  p_reason TEXT DEFAULT 'Anulação de documento'
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc RECORD;
  v_mov RECORD;
  v_inv_id UUID;
BEGIN
  SELECT id, company_id, warehouse_id, number
  INTO v_doc
  FROM public.documents
  WHERE id = p_document_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Idempotency: do not reverse twice
  IF EXISTS (
    SELECT 1 FROM public.stock_movements
    WHERE reference_doc_id = v_doc.id
      AND reference_doc_type = 'invoice_cancel'
  ) THEN
    RETURN;
  END IF;

  FOR v_mov IN
    SELECT variant_id, from_warehouse_id, quantity
    FROM public.stock_movements
    WHERE reference_doc_id = v_doc.id
      AND reference_doc_type = 'invoice'
      AND type = 'OUT'
      AND from_warehouse_id IS NOT NULL
  LOOP
    SELECT id INTO v_inv_id
    FROM public.stock_inventory
    WHERE warehouse_id = v_mov.from_warehouse_id
      AND variant_id = v_mov.variant_id
    ORDER BY last_updated_at DESC
    LIMIT 1;

    IF v_inv_id IS NOT NULL THEN
      UPDATE public.stock_inventory
      SET quantity = quantity + v_mov.quantity,
          last_updated_at = NOW()
      WHERE id = v_inv_id;
    ELSE
      INSERT INTO public.stock_inventory (company_id, warehouse_id, variant_id, quantity, last_updated_at)
      VALUES (v_doc.company_id, v_mov.from_warehouse_id, v_mov.variant_id, v_mov.quantity, NOW());
    END IF;

    INSERT INTO public.stock_movements (
      company_id, variant_id, from_warehouse_id, to_warehouse_id, type, quantity, reference_doc_type, reference_doc_id, notes
    ) VALUES (
      v_doc.company_id, v_mov.variant_id, NULL, v_mov.from_warehouse_id, 'IN', v_mov.quantity, 'invoice_cancel', v_doc.id,
      format('Reposição automática (%s) · %s', p_reason, COALESCE(v_doc.number, ''))
    );
  END LOOP;
END;
$$;

-- Trigger on documents: auto-reverse stock when an FT/VD/GR is cancelled
CREATE OR REPLACE FUNCTION public.tr_fn_sync_stock_on_document_cancel()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NEW.status = 'cancelado'
     AND NEW.type IN ('FT', 'VD', 'FR', 'GR') THEN
    PERFORM public.reverse_invoice_stock(NEW.id, 'Documento anulado');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_sync_stock_on_document_cancel ON public.documents;
CREATE TRIGGER tr_sync_stock_on_document_cancel
  AFTER UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.tr_fn_sync_stock_on_document_cancel();

-- 6. Atomic RPC for Manual Stock Entry / Exit / Adjustment (Products only!)
CREATE OR REPLACE FUNCTION public.adjust_warehouse_stock(
  p_company_id UUID,
  p_warehouse_id UUID,
  p_variant_id UUID,
  p_movement_type TEXT, -- 'IN' | 'OUT' | 'ADJUSTMENT'
  p_quantity NUMERIC,
  p_notes TEXT DEFAULT NULL
) RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prod_type TEXT;
  v_inv_id UUID;
  v_current_qty NUMERIC(12, 2) := 0;
  v_new_qty NUMERIC(12, 2) := 0;
  v_delta NUMERIC(12, 2) := 0;
  v_clean_type TEXT := UPPER(TRIM(COALESCE(p_movement_type, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.companies
    WHERE id = p_company_id AND user_id = auth.uid()
  ) AND NOT public.is_current_request_admin() THEN
    RAISE EXCEPTION 'Sem permissão para gerir o stock desta empresa.';
  END IF;

  SELECT LOWER(COALESCE(p.type, 'produto'))
  INTO v_prod_type
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  WHERE pv.id = p_variant_id AND p.company_id = p_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produto não encontrado no catálogo desta empresa.';
  END IF;

  IF v_prod_type <> 'produto' THEN
    RAISE EXCEPTION 'Gestão de stock aplica-se apenas a Produtos (não a Serviços).';
  END IF;

  IF v_clean_type NOT IN ('IN', 'OUT', 'ADJUSTMENT') THEN
    RAISE EXCEPTION 'Tipo de movimento inválido.';
  END IF;

  SELECT id, quantity INTO v_inv_id, v_current_qty
  FROM public.stock_inventory
  WHERE company_id = p_company_id
    AND warehouse_id = p_warehouse_id
    AND variant_id = p_variant_id
  ORDER BY last_updated_at DESC
  LIMIT 1;

  v_current_qty := COALESCE(v_current_qty, 0);

  IF v_clean_type = 'IN' THEN
    IF p_quantity <= 0 THEN RAISE EXCEPTION 'A quantidade de entrada deve ser superior a zero.'; END IF;
    v_new_qty := v_current_qty + p_quantity;
    v_delta := p_quantity;
  ELSIF v_clean_type = 'OUT' THEN
    IF p_quantity <= 0 THEN RAISE EXCEPTION 'A quantidade de saída deve ser superior a zero.'; END IF;
    v_new_qty := v_current_qty - p_quantity;
    v_delta := p_quantity;
  ELSE
    -- ADJUSTMENT sets the exact physical counted balance
    IF p_quantity < 0 THEN RAISE EXCEPTION 'O saldo ajustado não pode ser negativo.'; END IF;
    v_new_qty := p_quantity;
    v_delta := ABS(v_new_qty - v_current_qty);
  END IF;

  IF v_inv_id IS NOT NULL THEN
    UPDATE public.stock_inventory
    SET quantity = v_new_qty, last_updated_at = NOW()
    WHERE id = v_inv_id;
  ELSE
    INSERT INTO public.stock_inventory (company_id, warehouse_id, variant_id, quantity, last_updated_at)
    VALUES (p_company_id, p_warehouse_id, p_variant_id, v_new_qty, NOW());
  END IF;

  INSERT INTO public.stock_movements (
    company_id, variant_id, from_warehouse_id, to_warehouse_id, type, quantity, reference_doc_type, notes
  ) VALUES (
    p_company_id,
    p_variant_id,
    CASE WHEN v_clean_type = 'OUT' THEN p_warehouse_id ELSE NULL END,
    CASE WHEN v_clean_type IN ('IN', 'ADJUSTMENT') THEN p_warehouse_id ELSE NULL END,
    v_clean_type,
    v_delta,
    'manual',
    COALESCE(NULLIF(TRIM(p_notes), ''), CASE v_clean_type WHEN 'IN' THEN 'Entrada manual de stock' WHEN 'OUT' THEN 'Saída manual de stock' ELSE format('Ajuste de inventário (de %s para %s)', v_current_qty, v_new_qty) END)
  );

  RETURN v_new_qty;
END;
$$;

-- 7. Atomic RPC for Warehouse-to-Warehouse Transfer
CREATE OR REPLACE FUNCTION public.transfer_warehouse_stock(
  p_company_id UUID,
  p_from_warehouse_id UUID,
  p_to_warehouse_id UUID,
  p_variant_id UUID,
  p_quantity NUMERIC,
  p_notes TEXT DEFAULT NULL
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from_inv_id UUID;
  v_from_qty NUMERIC(12, 2) := 0;
  v_to_inv_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.companies
    WHERE id = p_company_id AND user_id = auth.uid()
  ) AND NOT public.is_current_request_admin() THEN
    RAISE EXCEPTION 'Sem permissão para transferir stock desta empresa.';
  END IF;

  IF p_from_warehouse_id = p_to_warehouse_id THEN
    RAISE EXCEPTION 'O armazém de origem e de destino devem ser diferentes.';
  END IF;

  IF COALESCE(p_quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'A quantidade a transferir deve ser superior a zero.';
  END IF;

  SELECT id, quantity INTO v_from_inv_id, v_from_qty
  FROM public.stock_inventory
  WHERE company_id = p_company_id
    AND warehouse_id = p_from_warehouse_id
    AND variant_id = p_variant_id
  ORDER BY last_updated_at DESC
  LIMIT 1;

  IF v_from_inv_id IS NULL OR COALESCE(v_from_qty, 0) < p_quantity THEN
    RAISE EXCEPTION 'Stock insuficiente no armazém de origem (disponível: %).', COALESCE(v_from_qty, 0);
  END IF;

  UPDATE public.stock_inventory
  SET quantity = quantity - p_quantity, last_updated_at = NOW()
  WHERE id = v_from_inv_id;

  SELECT id INTO v_to_inv_id
  FROM public.stock_inventory
  WHERE company_id = p_company_id
    AND warehouse_id = p_to_warehouse_id
    AND variant_id = p_variant_id
  ORDER BY last_updated_at DESC
  LIMIT 1;

  IF v_to_inv_id IS NOT NULL THEN
    UPDATE public.stock_inventory
    SET quantity = quantity + p_quantity, last_updated_at = NOW()
    WHERE id = v_to_inv_id;
  ELSE
    INSERT INTO public.stock_inventory (company_id, warehouse_id, variant_id, quantity, last_updated_at)
    VALUES (p_company_id, p_to_warehouse_id, p_variant_id, p_quantity, NOW());
  END IF;

  INSERT INTO public.stock_movements (
    company_id, variant_id, from_warehouse_id, to_warehouse_id, type, quantity, reference_doc_type, notes
  ) VALUES (
    p_company_id, p_variant_id, p_from_warehouse_id, p_to_warehouse_id, 'TRANSFER', p_quantity, 'manual_transfer',
    COALESCE(NULLIF(TRIM(p_notes), ''), 'Transferência entre armazéns')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_invoice_stock(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_invoice_stock(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_warehouse_stock(UUID, UUID, UUID, TEXT, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_warehouse_stock(UUID, UUID, UUID, UUID, NUMERIC, TEXT) TO authenticated;
