-- ============================================================
-- FatureAqui — Migration 0048:
-- 1) Bidirectional Sync between Documents (FT / RC / NC / ND)
--    and Payment Schedules (Partial Payments & Automatic Settlement)
-- 2) Remaining-balance-aware Payment Schedule Reminders
-- ============================================================

-- 1. Synchronize receivable payment_schedules whenever linked FT/RC/NC/ND changes
CREATE OR REPLACE FUNCTION public.sync_payment_schedules_for_invoice(
  p_company_id UUID,
  p_invoice_number TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ft RECORD;
  v_today DATE := (NOW() AT TIME ZONE 'Africa/Maputo')::date;
  v_rc_total NUMERIC(14, 2) := 0;
  v_nc_total NUMERIC(14, 2) := 0;
  v_nd_total NUMERIC(14, 2) := 0;
  v_net_total NUMERIC(14, 2) := 0;
  v_is_fully_paid BOOLEAN := false;
  v_latest_rc_id UUID := NULL;
  v_latest_rc_date DATE := NULL;
  v_budget NUMERIC(14, 2) := 0;
  v_applied NUMERIC(14, 2) := 0;
  v_is_row_paid BOOLEAN := false;
  v_next_status TEXT;
  rec RECORD;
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

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- If the invoice itself was cancelled, cancel any open schedules linked to it
  -- so there are never ghost pending receivables.
  IF v_ft.status = 'cancelado' THEN
    UPDATE public.payment_schedules
    SET status = 'cancelled',
        updated_at = NOW()
    WHERE company_id = p_company_id
      AND document_id = v_ft.id
      AND direction = 'receivable'
      AND status IN ('pending', 'overdue');
    RETURN;
  END IF;

  IF v_ft.status = 'rascunho' THEN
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

  SELECT id, COALESCE(payment_date, date)
  INTO v_latest_rc_id, v_latest_rc_date
  FROM public.documents
  WHERE company_id = p_company_id
    AND type = 'RC'
    AND reference_invoice = p_invoice_number
    AND status NOT IN ('rascunho', 'cancelado')
  ORDER BY COALESCE(payment_date, date) DESC, created_at DESC
  LIMIT 1;

  v_net_total := GREATEST(0, ROUND((COALESCE(v_ft.total, 0) + v_nd_total - v_nc_total)::numeric, 2));
  v_is_fully_paid :=
    v_rc_total >= (v_net_total - 0.01)
    AND (v_rc_total > 0 OR v_nc_total >= COALESCE(v_ft.total, 0));

  v_budget := GREATEST(0, ROUND(v_rc_total::numeric, 2));

  FOR rec IN
    SELECT id, amount, paid_amount, due_date, status, paid_date, paid_at, receipt_document_id
    FROM public.payment_schedules
    WHERE company_id = p_company_id
      AND document_id = v_ft.id
      AND direction = 'receivable'
      AND status <> 'cancelled'
    ORDER BY due_date ASC, installment_number ASC, created_at ASC
  LOOP
    IF v_is_fully_paid THEN
      v_applied := ROUND(COALESCE(rec.amount, 0)::numeric, 2);
      v_is_row_paid := true;
    ELSE
      v_applied := LEAST(v_budget, ROUND(COALESCE(rec.amount, 0)::numeric, 2));
      v_is_row_paid := (v_applied + 0.01) >= COALESCE(rec.amount, 0) AND COALESCE(rec.amount, 0) > 0;
      v_budget := GREATEST(0, ROUND((v_budget - v_applied)::numeric, 2));
    END IF;

    IF v_is_row_paid THEN
      v_next_status := 'paid';
      UPDATE public.payment_schedules
      SET paid_amount = ROUND(COALESCE(rec.amount, 0)::numeric, 2),
          status = v_next_status,
          paid_date = COALESCE(rec.paid_date, v_latest_rc_date, v_today),
          paid_at = COALESCE(rec.paid_at, NOW()),
          receipt_document_id = COALESCE(v_latest_rc_id, rec.receipt_document_id),
          updated_at = NOW()
      WHERE id = rec.id
        AND (
          status IS DISTINCT FROM v_next_status
          OR paid_amount IS DISTINCT FROM ROUND(COALESCE(rec.amount, 0)::numeric, 2)
          OR receipt_document_id IS DISTINCT FROM COALESCE(v_latest_rc_id, rec.receipt_document_id)
        );
    ELSE
      v_next_status := CASE WHEN rec.due_date < v_today THEN 'overdue' ELSE 'pending' END;
      UPDATE public.payment_schedules
      SET paid_amount = ROUND(v_applied::numeric, 2),
          status = v_next_status,
          paid_date = CASE WHEN v_applied > 0 THEN COALESCE(v_latest_rc_date, rec.paid_date) ELSE NULL END,
          paid_at = NULL,
          receipt_document_id = CASE WHEN v_applied > 0 THEN COALESCE(v_latest_rc_id, rec.receipt_document_id) ELSE NULL END,
          updated_at = NOW()
      WHERE id = rec.id
        AND (
          status IS DISTINCT FROM v_next_status
          OR paid_amount IS DISTINCT FROM ROUND(v_applied::numeric, 2)
          OR paid_at IS NOT NULL
        );
    END IF;
  END LOOP;
END;
$$;

-- 2. Extend recalculate_referenced_invoice_status() to always sync payment_schedules too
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
    PERFORM public.sync_payment_schedules_for_invoice(p_company_id, p_invoice_number);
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

  -- Keep linked payment_schedules in perfect sync with the invoice's real balance
  PERFORM public.sync_payment_schedules_for_invoice(p_company_id, p_invoice_number);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 3. Also sync schedules when an FT itself is cancelled
CREATE OR REPLACE FUNCTION public.trigger_sync_referenced_invoice_status()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.type IN ('RC', 'NC', 'ND') AND OLD.reference_invoice IS NOT NULL THEN
    PERFORM public.recalculate_referenced_invoice_status(OLD.company_id, OLD.reference_invoice);
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.type IN ('RC', 'NC', 'ND') AND NEW.reference_invoice IS NOT NULL THEN
    PERFORM public.recalculate_referenced_invoice_status(NEW.company_id, NEW.reference_invoice);
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.type = 'FT' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'cancelado' THEN
    PERFORM public.sync_payment_schedules_for_invoice(NEW.company_id, NEW.number);
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS tr_sync_referenced_invoice_status ON public.documents;
CREATE TRIGGER tr_sync_referenced_invoice_status
AFTER INSERT OR UPDATE OR DELETE ON public.documents
FOR EACH ROW EXECUTE FUNCTION public.trigger_sync_referenced_invoice_status();

-- 4. Update reminder processor so Push notifications display the remaining balance
CREATE OR REPLACE FUNCTION public.process_payment_schedule_reminders(
  p_company_id UUID DEFAULT NULL,
  p_ignore_time_gate BOOLEAN DEFAULT false
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'Africa/Maputo')::date;
  v_hour INTEGER := EXTRACT(HOUR FROM (NOW() AT TIME ZONE 'Africa/Maputo'))::integer;
  v_sent INTEGER := 0;
  rec RECORD;
  v_diff INTEGER;
  v_overdue_days INTEGER;
  v_should_send BOOLEAN;
  v_method_label TEXT;
  v_remaining NUMERIC(14, 2);
  v_amount_fmt TEXT;
  v_date_fmt TEXT;
  v_title TEXT;
  v_msg TEXT;
  v_notif_type TEXT;
  v_event_key TEXT;
BEGIN
  UPDATE public.payment_schedules
  SET status = 'overdue'
  WHERE status = 'pending'
    AND due_date < v_today
    AND (p_company_id IS NULL OR company_id = p_company_id);

  IF p_company_id IS NULL AND NOT p_ignore_time_gate AND v_hour < 8 THEN
    RETURN 0;
  END IF;

  FOR rec IN
    SELECT ps.*, c.user_id AS owner_user_id
    FROM public.payment_schedules ps
    JOIN public.companies c ON c.id = ps.company_id
    WHERE ps.status IN ('pending', 'overdue')
      AND (p_company_id IS NULL OR ps.company_id = p_company_id)
  LOOP
    v_remaining := GREATEST(0, ROUND((COALESCE(rec.amount, 0) - COALESCE(rec.paid_amount, 0))::numeric, 2));
    IF v_remaining <= 0.01 THEN
      CONTINUE;
    END IF;

    v_diff := (rec.due_date - v_today);
    v_should_send := false;

    IF v_diff >= 0 THEN
      IF v_diff = ANY(COALESCE(rec.remind_days_before, ARRAY[1, 0]::INTEGER[])) THEN
        v_should_send := true;
      END IF;
    ELSE
      v_overdue_days := -v_diff;
      IF COALESCE(rec.remind_on_overdue, true) AND v_overdue_days IN (1, 3, 7, 15, 30) THEN
        v_should_send := true;
      END IF;
    END IF;

    IF NOT v_should_send THEN
      CONTINUE;
    END IF;

    IF rec.last_reminded_on = v_today AND rec.last_reminded_offset = v_diff THEN
      CONTINUE;
    END IF;

    v_method_label := CASE rec.payment_method
      WHEN 'mpesa' THEN 'M-Pesa'
      WHEN 'emola' THEN 'e-Mola'
      WHEN 'numerario' THEN 'Numerário'
      WHEN 'transferencia' THEN 'Transferência Bancária'
      WHEN 'cheque' THEN 'Cheque'
      ELSE 'Outro método'
    END;

    v_amount_fmt := TRIM(to_char(v_remaining, 'FM999G999G990D00'));
    v_date_fmt := to_char(rec.due_date, 'DD/MM/YYYY');

    IF v_diff = 0 THEN
      v_notif_type := 'warning';
      v_event_key := 'payment_due_today';
      IF rec.direction = 'receivable' THEN
        v_title := format('Recebimento previsto hoje: %s', LEFT(rec.counterparty_name, 36));
        v_msg := format(
          '%s (%s MT via %s) vence hoje. Confirme o recebimento ou envie cobrança.',
          LEFT(rec.title, 45), v_amount_fmt, v_method_label
        );
      ELSE
        v_title := format('Pagamento agendado hoje: %s', LEFT(rec.counterparty_name, 36));
        v_msg := format(
          'Pagar %s MT a %s via %s (%s).',
          v_amount_fmt, LEFT(rec.counterparty_name, 30), v_method_label, LEFT(rec.title, 40)
        );
      END IF;
    ELSIF v_diff > 0 THEN
      v_notif_type := 'info';
      v_event_key := 'payment_upcoming';
      IF rec.direction = 'receivable' THEN
        v_title := format('Cobrança em %s dia(s): %s', v_diff, LEFT(rec.counterparty_name, 32));
        v_msg := format(
          '%s (%s MT via %s) vence em %s.',
          LEFT(rec.title, 45), v_amount_fmt, v_method_label, v_date_fmt
        );
      ELSE
        v_title := format('Pagamento em %s dia(s): %s', v_diff, LEFT(rec.counterparty_name, 32));
        v_msg := format(
          'Agendado pagar %s MT a %s via %s no dia %s.',
          v_amount_fmt, LEFT(rec.counterparty_name, 30), v_method_label, v_date_fmt
        );
      END IF;
    ELSE
      v_notif_type := 'error';
      v_event_key := 'payment_overdue';
      v_overdue_days := -v_diff;
      IF rec.direction = 'receivable' THEN
        v_title := format('Recebimento atrasado (%sd): %s', v_overdue_days, LEFT(rec.counterparty_name, 30));
        v_msg := format(
          '%s (%s MT via %s) venceu em %s e aguarda liquidação.',
          LEFT(rec.title, 45), v_amount_fmt, v_method_label, v_date_fmt
        );
      ELSE
        v_title := format('Pagamento atrasado (%sd): %s', v_overdue_days, LEFT(rec.counterparty_name, 30));
        v_msg := format(
          'Falta pagar %s MT a %s via %s (venceu em %s).',
          v_amount_fmt, LEFT(rec.counterparty_name, 30), v_method_label, v_date_fmt
        );
      END IF;
    END IF;

    INSERT INTO public.notifications (
      user_id,
      title,
      message,
      type,
      link,
      event_key,
      metadata,
      sound
    )
    VALUES (
      rec.owner_user_id,
      v_title,
      v_msg,
      v_notif_type,
      '/painel/pagamentos',
      v_event_key,
      jsonb_build_object(
        'schedule_id', rec.id,
        'direction', rec.direction,
        'due_date', rec.due_date,
        'payment_method', rec.payment_method,
        'amount', v_remaining
      ),
      true
    );

    UPDATE public.payment_schedules
    SET last_reminded_on = v_today,
        last_reminded_offset = v_diff
    WHERE id = rec.id;

    v_sent := v_sent + 1;
  END LOOP;

  RETURN v_sent;
END;
$$;

-- 5. One-time backfill to reconcile existing linked schedules with already-issued receipts
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT DISTINCT d.company_id, d.number
    FROM public.payment_schedules ps
    JOIN public.documents d ON d.id = ps.document_id
    WHERE ps.document_id IS NOT NULL
      AND ps.direction = 'receivable'
      AND ps.status <> 'cancelled'
      AND d.type = 'FT'
  LOOP
    PERFORM public.sync_payment_schedules_for_invoice(r.company_id, r.number);
  END LOOP;
END $$;
