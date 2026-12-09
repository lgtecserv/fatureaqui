-- ============================================================
-- FatureAqui — Migration 0040: Payment Schedules, Installments & Push Reminders
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Create public.payment_schedules table (receivables & payables)
CREATE TABLE IF NOT EXISTS public.payment_schedules (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('receivable', 'payable')),
  counterparty_name TEXT NOT NULL,
  counterparty_phone TEXT,
  counterparty_email TEXT,
  client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  document_id UUID REFERENCES public.documents(id) ON DELETE SET NULL,
  receipt_document_id UUID REFERENCES public.documents(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'geral' CHECK (
    category IN ('fatura', 'fornecedor', 'renda', 'salarios', 'impostos', 'servicos', 'geral')
  ),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'MZN',
  due_date DATE NOT NULL,
  paid_at TIMESTAMPTZ,
  paid_date DATE,
  installment_number INTEGER NOT NULL DEFAULT 1 CHECK (installment_number >= 1),
  total_installments INTEGER NOT NULL DEFAULT 1 CHECK (total_installments >= 1),
  installment_group_id UUID,
  is_recurring BOOLEAN NOT NULL DEFAULT false,
  recurrence_interval TEXT CHECK (
    recurrence_interval IS NULL
    OR recurrence_interval IN ('weekly', 'biweekly', 'monthly', 'quarterly', 'yearly')
  ),
  recurrence_day INTEGER CHECK (recurrence_day IS NULL OR (recurrence_day BETWEEN 1 AND 31)),
  payment_method TEXT NOT NULL DEFAULT 'transferencia' CHECK (
    payment_method IN ('numerario', 'mpesa', 'emola', 'transferencia', 'cheque', 'outro')
  ),
  payment_account_details TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'paid', 'overdue', 'cancelled')
  ),
  remind_days_before INTEGER[] NOT NULL DEFAULT ARRAY[1, 0]::INTEGER[],
  remind_on_overdue BOOLEAN NOT NULL DEFAULT true,
  last_reminded_offset INTEGER,
  last_reminded_on DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for dashboard, calendar, and scheduled reminder scans
CREATE INDEX IF NOT EXISTS idx_payment_schedules_company_due
  ON public.payment_schedules (company_id, due_date, status);

CREATE INDEX IF NOT EXISTS idx_payment_schedules_active_due
  ON public.payment_schedules (due_date, status)
  WHERE status IN ('pending', 'overdue');

CREATE INDEX IF NOT EXISTS idx_payment_schedules_document
  ON public.payment_schedules (document_id)
  WHERE document_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_schedules_group
  ON public.payment_schedules (installment_group_id)
  WHERE installment_group_id IS NOT NULL;

-- 2. Enable RLS & Company Policies
ALTER TABLE public.payment_schedules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own company payment schedules" ON public.payment_schedules;
CREATE POLICY "Users can view own company payment schedules" ON public.payment_schedules
  FOR SELECT
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.id = payment_schedules.company_id AND c.user_id = auth.uid()
    )
    OR public.is_admin_user(auth.uid())
  );

DROP POLICY IF EXISTS "Users can insert own company payment schedules" ON public.payment_schedules;
CREATE POLICY "Users can insert own company payment schedules" ON public.payment_schedules
  FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.id = payment_schedules.company_id AND c.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can update own company payment schedules" ON public.payment_schedules;
CREATE POLICY "Users can update own company payment schedules" ON public.payment_schedules
  FOR UPDATE
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.id = payment_schedules.company_id AND c.user_id = auth.uid()
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.id = payment_schedules.company_id AND c.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can delete own company payment schedules" ON public.payment_schedules;
CREATE POLICY "Users can delete own company payment schedules" ON public.payment_schedules
  FOR DELETE
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.id = payment_schedules.company_id AND c.user_id = auth.uid()
    )
  );

-- 3. Keep updated_at fresh
CREATE OR REPLACE FUNCTION public.tr_fn_payment_schedules_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_payment_schedules_updated_at ON public.payment_schedules;
CREATE TRIGGER tr_payment_schedules_updated_at
  BEFORE UPDATE ON public.payment_schedules
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_payment_schedules_updated_at();

-- 4. Enable Realtime sync
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'payment_schedules'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.payment_schedules;
  END IF;
END $$;

-- 5. Server-side Scheduled Reminder Processor (inserts into public.notifications -> triggers instant Web Push & Native Android FCM!)
CREATE OR REPLACE FUNCTION public.process_payment_schedule_reminders(
  p_company_id UUID DEFAULT NULL,
  p_ignore_time_gate BOOLEAN DEFAULT false
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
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
  v_amount_fmt TEXT;
  v_date_fmt TEXT;
  v_title TEXT;
  v_msg TEXT;
  v_notif_type TEXT;
  v_event_key TEXT;
BEGIN
  -- 5a. Mark past-due pending schedules as overdue automatically
  UPDATE public.payment_schedules
  SET status = 'overdue'
  WHERE status = 'pending'
    AND due_date < v_today
    AND (p_company_id IS NULL OR company_id = p_company_id);

  -- Outside manual/company-specific runs, dispatch daily reminders starting from 08:00 CAT
  IF p_company_id IS NULL AND NOT p_ignore_time_gate AND v_hour < 8 THEN
    RETURN 0;
  END IF;

  -- 5b. Scan active pending/overdue schedules matching configured reminder days
  FOR rec IN
    SELECT ps.*, c.user_id AS owner_user_id
    FROM public.payment_schedules ps
    JOIN public.companies c ON c.id = ps.company_id
    WHERE ps.status IN ('pending', 'overdue')
      AND (p_company_id IS NULL OR ps.company_id = p_company_id)
  LOOP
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

    -- Prevent duplicate push notifications on the same day & reminder step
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

    v_amount_fmt := TRIM(to_char(COALESCE(rec.amount, 0), 'FM999G999G990D00'));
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

    -- Insert notification -> tr_notify_push_on_notification sends Web Push & Native FCM Push automatically!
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
        'amount', rec.amount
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

-- 6. Authenticated RPC so the user or UI can trigger/verify reminders for their own company immediately
CREATE OR REPLACE FUNCTION public.sync_company_payment_reminders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_company_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT id INTO v_company_id
  FROM public.companies
  WHERE user_id = auth.uid()
  LIMIT 1;

  IF v_company_id IS NULL THEN
    RETURN 0;
  END IF;

  RETURN public.process_payment_schedule_reminders(v_company_id, true);
END;
$$;

REVOKE ALL ON FUNCTION public.process_payment_schedule_reminders(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_payment_schedule_reminders(UUID, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_company_payment_reminders() TO authenticated;

-- 7. Schedule hourly job via pg_cron safely using dynamic SQL so compilation never fails if cron schema is absent
DO $$
DECLARE
  v_job_id BIGINT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    BEGIN
      CREATE EXTENSION IF NOT EXISTS pg_cron;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE NOTICE 'Could not create pg_cron extension automatically: %', SQLERRM;
    END;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    EXECUTE 'SELECT jobid FROM cron.job WHERE jobname = ''fatureaqui-payment-reminders'' LIMIT 1'
      INTO v_job_id;

    IF v_job_id IS NOT NULL THEN
      EXECUTE format('SELECT cron.unschedule(%s)', v_job_id);
    END IF;

    EXECUTE $sql$
      SELECT cron.schedule(
        'fatureaqui-payment-reminders',
        '0 * * * *',
        'SELECT public.process_payment_schedule_reminders(NULL, false);'
      )
    $sql$;
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron setup deferred: %', SQLERRM;
END $$;
