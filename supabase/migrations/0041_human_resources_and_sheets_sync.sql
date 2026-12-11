-- ============================================================
-- FatureAqui — Migration 0041: Human Resources (RH), Restricted HR Profile,
-- Payroll & Leaves, Bidirectional Google Sheets Sync, and Overdue Push Upgrade
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ------------------------------------------------------------
-- 1. Restricted HR Profile per Company (`hr_profiles`)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE CASCADE,
  hr_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  hr_name TEXT NOT NULL,
  hr_email TEXT NOT NULL,
  hr_phone TEXT,
  hr_department_title TEXT NOT NULL DEFAULT 'Recursos Humanos',
  strict_hr_only BOOLEAN NOT NULL DEFAULT true,
  restrict_salary_to_hr BOOLEAN NOT NULL DEFAULT true,
  pin_hash TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hr_profiles_hr_user
  ON public.hr_profiles (hr_user_id)
  WHERE hr_user_id IS NOT NULL AND is_active = true;

ALTER TABLE public.hr_profiles ENABLE ROW LEVEL SECURITY;

-- Helpers (SECURITY DEFINER) for fast, non-recursive RBAC checks
CREATE OR REPLACE FUNCTION public.get_hr_company_id_for_user(p_user_id UUID)
RETURNS UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT company_id
  FROM public.hr_profiles
  WHERE hr_user_id = p_user_id
    AND is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_hr_only_user(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.hr_profiles hp
    WHERE hp.hr_user_id = p_user_id
      AND hp.is_active = true
      AND NOT EXISTS (
        SELECT 1 FROM public.companies c WHERE c.user_id = p_user_id
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_hr_company(p_company_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT (
    public.is_admin_user(p_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.hr_profiles hp
      WHERE hp.company_id = p_company_id
        AND hp.hr_user_id = p_user_id
        AND hp.is_active = true
    )
    OR (
      EXISTS (
        SELECT 1
        FROM public.companies c
        WHERE c.id = p_company_id
          AND c.user_id = p_user_id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.hr_profiles hp
        WHERE hp.company_id = p_company_id
          AND hp.is_active = true
          AND hp.strict_hr_only = true
      )
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_hr_salaries(p_company_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT (
    public.is_admin_user(p_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.hr_profiles hp
      WHERE hp.company_id = p_company_id
        AND hp.hr_user_id = p_user_id
        AND hp.is_active = true
    )
    OR (
      EXISTS (
        SELECT 1
        FROM public.companies c
        WHERE c.id = p_company_id
          AND c.user_id = p_user_id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.hr_profiles hp
        WHERE hp.company_id = p_company_id
          AND hp.is_active = true
          AND (hp.strict_hr_only = true OR hp.restrict_salary_to_hr = true)
      )
    )
  );
$$;

-- RLS policies for `hr_profiles` (Owner manages profile configuration; HR user views own profile)
DROP POLICY IF EXISTS "Company owner or HR user can read hr_profiles" ON public.hr_profiles;
CREATE POLICY "Company owner or HR user can read hr_profiles" ON public.hr_profiles
  FOR SELECT
  USING (
    auth.uid() = hr_user_id
    OR EXISTS (SELECT 1 FROM public.companies c WHERE c.id = hr_profiles.company_id AND c.user_id = auth.uid())
    OR public.is_admin_user(auth.uid())
  );

DROP POLICY IF EXISTS "Company owner can insert hr_profiles" ON public.hr_profiles;
CREATE POLICY "Company owner can insert hr_profiles" ON public.hr_profiles
  FOR INSERT
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.companies c WHERE c.id = hr_profiles.company_id AND c.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Company owner or HR user can update hr_profiles" ON public.hr_profiles;
CREATE POLICY "Company owner or HR user can update hr_profiles" ON public.hr_profiles
  FOR UPDATE
  USING (
    auth.uid() = hr_user_id
    OR EXISTS (SELECT 1 FROM public.companies c WHERE c.id = hr_profiles.company_id AND c.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Company owner can delete hr_profiles" ON public.hr_profiles;
CREATE POLICY "Company owner can delete hr_profiles" ON public.hr_profiles
  FOR DELETE
  USING (
    EXISTS (SELECT 1 FROM public.companies c WHERE c.id = hr_profiles.company_id AND c.user_id = auth.uid())
  );

-- RPC used by PainelLayout so dedicated HR logins load their linked company cleanly
CREATE OR REPLACE FUNCTION public.get_my_painel_context()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_company public.companies%ROWTYPE;
  v_hr_profile public.hr_profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  -- Priority 1: Direct company owner
  SELECT * INTO v_company
  FROM public.companies
  WHERE user_id = v_uid
  LIMIT 1;

  IF v_company.id IS NOT NULL THEN
    SELECT * INTO v_hr_profile
    FROM public.hr_profiles
    WHERE company_id = v_company.id
    LIMIT 1;

    RETURN jsonb_build_object(
      'role', 'owner',
      'company', to_jsonb(v_company),
      'hr_profile', CASE WHEN v_hr_profile.id IS NOT NULL THEN to_jsonb(v_hr_profile) ELSE NULL END
    );
  END IF;

  -- Priority 2: Dedicated HR Profile User
  SELECT * INTO v_hr_profile
  FROM public.hr_profiles
  WHERE hr_user_id = v_uid
    AND is_active = true
  LIMIT 1;

  IF v_hr_profile.id IS NOT NULL THEN
    SELECT * INTO v_company
    FROM public.companies
    WHERE id = v_hr_profile.company_id
    LIMIT 1;

    IF v_company.id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'role', 'hr_manager',
        'company', to_jsonb(v_company),
        'hr_profile', to_jsonb(v_hr_profile)
      );
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_painel_context() TO authenticated;

-- ------------------------------------------------------------
-- 2. Collaborators Master Table (`hr_employees` — mirrors Colaboradores A..AF)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_employees (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  preferred_name TEXT,
  birth_date DATE,
  gender TEXT,
  nationality TEXT DEFAULT 'Moçambicana',
  marital_status TEXT,
  document_number TEXT,
  document_expiry DATE,
  nuit TEXT,
  inss_number TEXT,
  phone TEXT,
  whatsapp TEXT,
  email TEXT,
  province TEXT,
  city TEXT,
  address TEXT,
  job_title TEXT,
  department TEXT,
  direct_manager TEXT,
  hire_date DATE,
  contract_type TEXT DEFAULT 'Efetivo',
  work_location TEXT,
  work_schedule TEXT DEFAULT '08:00–17:00',
  status TEXT NOT NULL DEFAULT 'Ativo' CHECK (status IN ('Ativo', 'Suspenso', 'Desligado')),
  contract_end_date DATE,
  probation_end_date DATE,
  termination_date DATE,
  notes TEXT,
  custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, employee_code)
);

CREATE INDEX IF NOT EXISTS idx_hr_employees_company_status
  ON public.hr_employees (company_id, status);

CREATE INDEX IF NOT EXISTS idx_hr_employees_company_expiry
  ON public.hr_employees (company_id, document_expiry, contract_end_date, probation_end_date);

ALTER TABLE public.hr_employees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "HR authorized users can manage hr_employees" ON public.hr_employees;
CREATE POLICY "HR authorized users can manage hr_employees" ON public.hr_employees
  FOR ALL
  USING (public.can_access_hr_company(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_company(company_id, auth.uid()));

-- ------------------------------------------------------------
-- 3. Emergency Contacts (`hr_emergency_contacts` — sheet Emergência)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_emergency_contacts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  contact_name TEXT NOT NULL,
  relationship TEXT,
  phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id)
);

ALTER TABLE public.hr_emergency_contacts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "HR authorized users can manage hr_emergency_contacts" ON public.hr_emergency_contacts;
CREATE POLICY "HR authorized users can manage hr_emergency_contacts" ON public.hr_emergency_contacts
  FOR ALL
  USING (public.can_access_hr_company(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_company(company_id, auth.uid()));

-- ------------------------------------------------------------
-- 4. Education & Previous Experience (`hr_education_records` — sheet Formação)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_education_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  academic_level TEXT,
  institution TEXT,
  course_area TEXT,
  certificates TEXT,
  languages TEXT,
  previous_experience TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id)
);

ALTER TABLE public.hr_education_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "HR authorized users can manage hr_education_records" ON public.hr_education_records;
CREATE POLICY "HR authorized users can manage hr_education_records" ON public.hr_education_records
  FOR ALL
  USING (public.can_access_hr_company(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_company(company_id, auth.uid()));

-- ------------------------------------------------------------
-- 5. Documents Checklist (`hr_employee_documents` — sheet Documentos)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_employee_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  has_bi BOOLEAN NOT NULL DEFAULT false,
  has_nuit BOOLEAN NOT NULL DEFAULT false,
  has_cv BOOLEAN NOT NULL DEFAULT false,
  has_certificates BOOLEAN NOT NULL DEFAULT false,
  has_photo BOOLEAN NOT NULL DEFAULT false,
  has_signed_contract BOOLEAN NOT NULL DEFAULT false,
  has_nda BOOLEAN NOT NULL DEFAULT false,
  has_consent BOOLEAN NOT NULL DEFAULT false,
  folder_url TEXT,
  last_verified_at DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id)
);

ALTER TABLE public.hr_employee_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "HR authorized users can manage hr_employee_documents" ON public.hr_employee_documents;
CREATE POLICY "HR authorized users can manage hr_employee_documents" ON public.hr_employee_documents
  FOR ALL
  USING (public.can_access_hr_company(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_company(company_id, auth.uid()));

-- ------------------------------------------------------------
-- 6. Restricted Employee Compensation (`hr_employee_payments` — sheet Pagamentos)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_employee_payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  payment_method TEXT DEFAULT 'Banco',
  bank_or_operator TEXT,
  account_number TEXT,
  base_salary NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (base_salary >= 0),
  allowances NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (allowances >= 0),
  inss_employee_pct NUMERIC(5, 2) NOT NULL DEFAULT 3.00,
  inss_employer_pct NUMERIC(5, 2) NOT NULL DEFAULT 4.00,
  irps_monthly NUMERIC(14, 2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'MZN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id)
);

ALTER TABLE public.hr_employee_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Only HR salary role can manage hr_employee_payments" ON public.hr_employee_payments;
CREATE POLICY "Only HR salary role can manage hr_employee_payments" ON public.hr_employee_payments
  FOR ALL
  USING (public.can_access_hr_salaries(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_salaries(company_id, auth.uid()));

-- ------------------------------------------------------------
-- 7. Dependents (`hr_dependents` — sheet Dependentes)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_dependents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  dependent_name TEXT NOT NULL,
  relationship TEXT,
  birth_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.hr_dependents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "HR authorized users can manage hr_dependents" ON public.hr_dependents;
CREATE POLICY "HR authorized users can manage hr_dependents" ON public.hr_dependents
  FOR ALL
  USING (public.can_access_hr_company(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_company(company_id, auth.uid()));

-- ------------------------------------------------------------
-- 8. Change History (`hr_change_history` — sheet Histórico)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_change_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  change_date DATE NOT NULL DEFAULT CURRENT_DATE,
  change_type TEXT NOT NULL,
  previous_value TEXT,
  new_value TEXT,
  recorded_by TEXT DEFAULT 'RH',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hr_change_history_emp
  ON public.hr_change_history (company_id, employee_id, change_date DESC);

ALTER TABLE public.hr_change_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "HR authorized users can manage hr_change_history" ON public.hr_change_history;
CREATE POLICY "HR authorized users can manage hr_change_history" ON public.hr_change_history
  FOR ALL
  USING (public.can_access_hr_company(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_company(company_id, auth.uid()));

-- ------------------------------------------------------------
-- 9. Value-Add: Leaves & Absences (`hr_leaves`)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_leaves (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  leave_type TEXT NOT NULL DEFAULT 'ferias' CHECK (
    leave_type IN ('ferias', 'doenca', 'maternidade', 'paternidade', 'justificada', 'injustificada', 'dispensa')
  ),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  days_count INTEGER NOT NULL DEFAULT 1 CHECK (days_count >= 1),
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovado', 'rejeitado')),
  reason TEXT,
  approved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.hr_leaves ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "HR authorized users can manage hr_leaves" ON public.hr_leaves;
CREATE POLICY "HR authorized users can manage hr_leaves" ON public.hr_leaves
  FOR ALL
  USING (public.can_access_hr_company(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_company(company_id, auth.uid()));

-- ------------------------------------------------------------
-- 10. Value-Add: Monthly Payroll Runs & Items (`hr_payroll_runs`, `hr_payroll_items`)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_payroll_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  period_month INTEGER NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  period_year INTEGER NOT NULL CHECK (period_year BETWEEN 2020 AND 2100),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'processado', 'pago')),
  total_gross NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_inss_employee NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_inss_employer NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_irps NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_net NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payment_schedule_id UUID REFERENCES public.payment_schedules(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, period_year, period_month)
);

CREATE TABLE IF NOT EXISTS public.hr_payroll_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  payroll_run_id UUID NOT NULL REFERENCES public.hr_payroll_runs(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  base_salary NUMERIC(14, 2) NOT NULL DEFAULT 0,
  allowances NUMERIC(14, 2) NOT NULL DEFAULT 0,
  overtime_bonus NUMERIC(14, 2) NOT NULL DEFAULT 0,
  deductions NUMERIC(14, 2) NOT NULL DEFAULT 0,
  gross_salary NUMERIC(14, 2) NOT NULL DEFAULT 0,
  inss_employee NUMERIC(14, 2) NOT NULL DEFAULT 0,
  inss_employer NUMERIC(14, 2) NOT NULL DEFAULT 0,
  irps_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  net_salary NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payment_method TEXT DEFAULT 'Banco',
  account_number TEXT,
  is_paid BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (payroll_run_id, employee_id)
);

ALTER TABLE public.hr_payroll_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Only HR salary role can manage hr_payroll_runs" ON public.hr_payroll_runs;
CREATE POLICY "Only HR salary role can manage hr_payroll_runs" ON public.hr_payroll_runs
  FOR ALL
  USING (public.can_access_hr_salaries(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_salaries(company_id, auth.uid()));

ALTER TABLE public.hr_payroll_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Only HR salary role can manage hr_payroll_items" ON public.hr_payroll_items;
CREATE POLICY "Only HR salary role can manage hr_payroll_items" ON public.hr_payroll_items
  FOR ALL
  USING (public.can_access_hr_salaries(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_salaries(company_id, auth.uid()));

-- ------------------------------------------------------------
-- 11. Bidirectional Google Sheets Sync (`hr_sheet_connections`, `hr_sheet_sync_logs`)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hr_sheet_connections (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE CASCADE,
  spreadsheet_url TEXT,
  spreadsheet_id TEXT,
  apps_script_webhook_url TEXT,
  sync_secret TEXT NOT NULL DEFAULT replace(uuid_generate_v4()::text || uuid_generate_v4()::text, '-', ''),
  sync_mode TEXT NOT NULL DEFAULT 'apps_script_2way' CHECK (sync_mode IN ('apps_script_2way', 'csv_readonly')),
  auto_sync_enabled BOOLEAN NOT NULL DEFAULT true,
  last_synced_at TIMESTAMPTZ,
  last_sync_direction TEXT,
  last_sync_status TEXT,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hr_sheet_sync_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('sheets_to_app', 'app_to_sheets', 'excel_import')),
  status TEXT NOT NULL CHECK (status IN ('success', 'partial', 'error')),
  rows_affected INTEGER NOT NULL DEFAULT 0,
  summary TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.hr_sheet_connections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "HR authorized users can manage hr_sheet_connections" ON public.hr_sheet_connections;
CREATE POLICY "HR authorized users can manage hr_sheet_connections" ON public.hr_sheet_connections
  FOR ALL
  USING (public.can_access_hr_company(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_company(company_id, auth.uid()));

ALTER TABLE public.hr_sheet_sync_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "HR authorized users can view hr_sheet_sync_logs" ON public.hr_sheet_sync_logs;
CREATE POLICY "HR authorized users can view hr_sheet_sync_logs" ON public.hr_sheet_sync_logs
  FOR ALL
  USING (public.can_access_hr_company(company_id, auth.uid()))
  WITH CHECK (public.can_access_hr_company(company_id, auth.uid()));

-- Updated_at trigger helper for HR tables
CREATE OR REPLACE FUNCTION public.tr_fn_hr_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'hr_profiles',
    'hr_employees',
    'hr_emergency_contacts',
    'hr_education_records',
    'hr_employee_documents',
    'hr_employee_payments',
    'hr_leaves',
    'hr_payroll_runs',
    'hr_sheet_connections'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS tr_%s_updated_at ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER tr_%s_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tr_fn_hr_updated_at()',
      tbl, tbl
    );
  END LOOP;
END $$;

-- Realtime support for instant Google Sheets -> FatureAqui UI updates
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'hr_employees',
    'hr_employee_payments',
    'hr_employee_documents',
    'hr_sheet_connections',
    'hr_sheet_sync_logs'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- 12. Upgrade Overdue Payment Reminders + Add HR Expiry Push Alerts
-- ------------------------------------------------------------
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
  -- 1. Mark past-due pending schedules as overdue automatically
  UPDATE public.payment_schedules
  SET status = 'overdue'
  WHERE status = 'pending'
    AND due_date < v_today
    AND (p_company_id IS NULL OR company_id = p_company_id);

  IF p_company_id IS NULL AND NOT p_ignore_time_gate AND v_hour < 8 THEN
    RETURN 0;
  END IF;

  -- 2. Scan pending/overdue schedules with expanded overdue milestones + first overdue fallback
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
      IF COALESCE(rec.remind_on_overdue, true) THEN
        IF v_overdue_days IN (1, 2, 3, 5, 7, 10, 14, 21, 30)
           OR rec.last_reminded_offset IS NULL
           OR rec.last_reminded_offset >= 0 THEN
          v_should_send := true;
        END IF;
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

    INSERT INTO public.notifications (
      user_id, title, message, type, link, event_key, metadata, sound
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

-- HR Expiry & Birthday Push Reminders
CREATE OR REPLACE FUNCTION public.process_hr_expiry_reminders(
  p_company_id UUID DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'Africa/Maputo')::date;
  v_sent INTEGER := 0;
  emp RECORD;
  v_target_user UUID;
  v_msg TEXT;
BEGIN
  FOR emp IN
    SELECT
      e.*,
      c.user_id AS owner_user_id,
      hp.hr_user_id,
      hp.strict_hr_only,
      hp.is_active AS hr_active
    FROM public.hr_employees e
    JOIN public.companies c ON c.id = e.company_id
    LEFT JOIN public.hr_profiles hp ON hp.company_id = e.company_id
    WHERE e.status = 'Ativo'
      AND (p_company_id IS NULL OR e.company_id = p_company_id)
  LOOP
    -- Send to dedicated HR account when active; otherwise (or when not strict) owner
    v_target_user := CASE
      WHEN emp.hr_user_id IS NOT NULL AND emp.hr_active = true THEN emp.hr_user_id
      ELSE emp.owner_user_id
    END;

    -- 1. BI / ID expiry at 30d, 7d, 0d, or expired 1d
    IF emp.document_expiry IS NOT NULL
       AND (emp.document_expiry - v_today) IN (30, 7, 0, -1)
       AND NOT EXISTS (
         SELECT 1 FROM public.notifications n
         WHERE n.user_id = v_target_user
           AND n.event_key = 'hr_doc_expiry'
           AND (n.metadata ->> 'employee_id') = emp.id::text
           AND (n.created_at AT TIME ZONE 'Africa/Maputo')::date = v_today
       ) THEN
      v_msg := CASE
        WHEN emp.document_expiry < v_today THEN format('BI/Documento de %s (%s) expirou.', emp.full_name, emp.employee_code)
        WHEN emp.document_expiry = v_today THEN format('BI/Documento de %s (%s) expira hoje!', emp.full_name, emp.employee_code)
        ELSE format('BI/Documento de %s (%s) expira em %s dia(s).', emp.full_name, emp.employee_code, (emp.document_expiry - v_today))
      END;
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, metadata, sound)
      VALUES (v_target_user, 'Alerta RH: Documento a expirar', v_msg, 'warning', '/painel/rh', 'hr_doc_expiry', jsonb_build_object('employee_id', emp.id), true);
      v_sent := v_sent + 1;
    END IF;

    -- 2. Contract end at 60d, 30d, 7d, 0d
    IF emp.contract_end_date IS NOT NULL
       AND (emp.contract_end_date - v_today) IN (60, 30, 7, 0)
       AND NOT EXISTS (
         SELECT 1 FROM public.notifications n
         WHERE n.user_id = v_target_user
           AND n.event_key = 'hr_contract_expiry'
           AND (n.metadata ->> 'employee_id') = emp.id::text
           AND (n.created_at AT TIME ZONE 'Africa/Maputo')::date = v_today
       ) THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, metadata, sound)
      VALUES (
        v_target_user,
        'Alerta RH: Fim de Contrato',
        format('Contrato de %s (%s) termina em %s dia(s) (%s).', emp.full_name, emp.employee_code, (emp.contract_end_date - v_today), to_char(emp.contract_end_date, 'DD/MM/YYYY')),
        'warning',
        '/painel/rh',
        'hr_contract_expiry',
        jsonb_build_object('employee_id', emp.id),
        true
      );
      v_sent := v_sent + 1;
    END IF;

    -- 3. Probation end at 15d, 7d, 0d
    IF emp.probation_end_date IS NOT NULL
       AND (emp.probation_end_date - v_today) IN (15, 7, 0)
       AND NOT EXISTS (
         SELECT 1 FROM public.notifications n
         WHERE n.user_id = v_target_user
           AND n.event_key = 'hr_probation_expiry'
           AND (n.metadata ->> 'employee_id') = emp.id::text
           AND (n.created_at AT TIME ZONE 'Africa/Maputo')::date = v_today
       ) THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, metadata, sound)
      VALUES (
        v_target_user,
        'Alerta RH: Período Experimental',
        format('Período experimental de %s (%s) termina em %s dia(s).', emp.full_name, emp.employee_code, (emp.probation_end_date - v_today)),
        'info',
        '/painel/rh',
        'hr_probation_expiry',
        jsonb_build_object('employee_id', emp.id),
        true
      );
      v_sent := v_sent + 1;
    END IF;
  END LOOP;

  RETURN v_sent;
END;
$$;

REVOKE ALL ON FUNCTION public.process_hr_expiry_reminders(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_hr_expiry_reminders(UUID) TO service_role;

DO $$
DECLARE
  v_job_id BIGINT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    EXECUTE 'SELECT jobid FROM cron.job WHERE jobname = ''fatureaqui-hr-reminders'' LIMIT 1'
      INTO v_job_id;
    IF v_job_id IS NOT NULL THEN
      EXECUTE format('SELECT cron.unschedule(%s)', v_job_id);
    END IF;
    EXECUTE $sql$
      SELECT cron.schedule(
        'fatureaqui-hr-reminders',
        '15 6 * * *',
        'SELECT public.process_hr_expiry_reminders(NULL);'
      )
    $sql$;
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron HR setup deferred: %', SQLERRM;
END $$;

-- ------------------------------------------------------------
-- 13. Safe Cross-Table RLS Access for Dedicated HR Accounts
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "HR user can read linked company" ON public.companies;
CREATE POLICY "HR user can read linked company" ON public.companies
  FOR SELECT
  USING (public.get_hr_company_id_for_user(auth.uid()) = id);

DROP POLICY IF EXISTS "HR user can read company subscription" ON public.subscriptions;
CREATE POLICY "HR user can read company subscription" ON public.subscriptions
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.user_id = subscriptions.user_id
        AND public.get_hr_company_id_for_user(auth.uid()) = c.id
    )
  );

DROP POLICY IF EXISTS "HR user can manage employment contracts" ON public.contracts;
CREATE POLICY "HR user can manage employment contracts" ON public.contracts
  FOR ALL
  USING (
    public.get_hr_company_id_for_user(auth.uid()) = company_id
    AND contract_type IN ('trabalho_prazo_certo', 'trabalho_indeterminado')
  )
  WITH CHECK (
    public.get_hr_company_id_for_user(auth.uid()) = company_id
    AND contract_type IN ('trabalho_prazo_certo', 'trabalho_indeterminado')
  );

DROP POLICY IF EXISTS "HR user can schedule payroll payments" ON public.payment_schedules;
CREATE POLICY "HR user can schedule payroll payments" ON public.payment_schedules
  FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND public.get_hr_company_id_for_user(auth.uid()) = company_id
    AND category = 'salarios'
  );
