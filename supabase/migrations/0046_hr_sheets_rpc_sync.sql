-- ============================================================
-- FatureAqui — Migration 0046: Direct Google Sheets Bidirectional Sync RPC
-- Enables live Google Sheets <-> FatureAqui sync via Postgres RPC
-- without requiring Supabase CLI Edge Function deployment.
-- ============================================================

CREATE OR REPLACE FUNCTION public.hr_safe_parse_date(p_val TEXT)
RETURNS DATE
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean TEXT := TRIM(COALESCE(p_val, ''));
  v_num NUMERIC;
  v_dmy TEXT[];
BEGIN
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;

  IF v_clean ~ '^\d{4}-\d{2}-\d{2}' THEN
    RETURN LEFT(v_clean, 10)::date;
  END IF;

  IF v_clean ~ '^\d{1,2}[/-]\d{1,2}[/-]\d{4}$' THEN
    v_dmy := regexp_match(v_clean, '^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$');
    IF v_dmy IS NOT NULL THEN
      RETURN make_date(v_dmy[3]::int, v_dmy[2]::int, v_dmy[1]::int);
    END IF;
  END IF;

  IF v_clean ~ '^\d+(\.\d+)?$' THEN
    v_num := v_clean::numeric;
    IF v_num > 20000 AND v_num < 100000 THEN
      RETURN (DATE '1899-12-30' + ROUND(v_num)::int);
    END IF;
  END IF;

  RETURN v_clean::date;
EXCEPTION
  WHEN OTHERS THEN
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.hr_safe_parse_num(p_val TEXT)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean TEXT;
BEGIN
  v_clean := TRIM(COALESCE(p_val, ''));
  IF v_clean = '' THEN
    RETURN 0;
  END IF;
  v_clean := regexp_replace(v_clean, '(MZN|MT|\s)', '', 'gi');
  IF v_clean ~ '^\d{1,3}(\.\d{3})+(,\d+)?$' THEN
    v_clean := replace(v_clean, '.', '');
  END IF;
  v_clean := replace(v_clean, ',', '.');
  RETURN GREATEST(0, COALESCE(v_clean::numeric, 0));
EXCEPTION
  WHEN OTHERS THEN
    RETURN 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.hr_safe_parse_bool(p_val TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT LOWER(TRIM(COALESCE(p_val, ''))) IN ('sim', 'yes', 'true', '1', 'ok', 's');
$$;

CREATE OR REPLACE FUNCTION public.ingest_hr_sheets_webhook(
  p_company_id UUID,
  p_sync_secret TEXT,
  p_payload JSONB,
  p_force BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conn public.hr_sheet_connections%ROWTYPE;
  v_rows_affected INTEGER := 0;
  v_rec JSONB;
  v_code TEXT;
  v_name TEXT;
  v_status TEXT;
  v_emp_id UUID;
  v_affected_dep_emp_ids UUID[] := ARRAY[]::UUID[];
BEGIN
  IF p_company_id IS NULL OR NULLIF(TRIM(COALESCE(p_sync_secret, '')), '') IS NULL THEN
    RAISE EXCEPTION 'company_id e sync_secret são obrigatórios.';
  END IF;

  SELECT * INTO v_conn
  FROM public.hr_sheet_connections
  WHERE company_id = p_company_id
    AND sync_secret = TRIM(p_sync_secret)
  LIMIT 1;

  IF v_conn.id IS NULL THEN
    RAISE EXCEPTION 'Chave de sincronização inválida para esta empresa.';
  END IF;

  IF NOT COALESCE(v_conn.auto_sync_enabled, true) AND NOT COALESCE(p_force, false) THEN
    RETURN jsonb_build_object('ok', true, 'skipped', true, 'reason', 'auto_sync_disabled');
  END IF;

  -- 1. Colaboradores
  IF jsonb_typeof(p_payload->'employees') = 'array' THEN
    FOR v_rec IN SELECT value FROM jsonb_array_elements(p_payload->'employees')
    LOOP
      v_code := TRIM(COALESCE(v_rec->>'employee_code', ''));
      v_name := TRIM(COALESCE(v_rec->>'full_name', ''));
      IF v_code = '' OR v_name = '' THEN
        CONTINUE;
      END IF;

      v_status := TRIM(COALESCE(v_rec->>'status', 'Ativo'));
      IF v_status NOT IN ('Ativo', 'Suspenso', 'Desligado') THEN
        v_status := 'Ativo';
      END IF;

      INSERT INTO public.hr_employees (
        company_id, employee_code, full_name, preferred_name, birth_date, gender,
        nationality, marital_status, document_number, document_expiry, nuit, inss_number,
        phone, whatsapp, email, province, city, address, job_title, department,
        direct_manager, hire_date, contract_type, work_location, work_schedule,
        status, contract_end_date, probation_end_date, termination_date, notes
      )
      VALUES (
        p_company_id,
        v_code,
        v_name,
        NULLIF(TRIM(COALESCE(v_rec->>'preferred_name', '')), ''),
        public.hr_safe_parse_date(v_rec->>'birth_date'),
        NULLIF(TRIM(COALESCE(v_rec->>'gender', '')), ''),
        COALESCE(NULLIF(TRIM(COALESCE(v_rec->>'nationality', '')), ''), 'Moçambicana'),
        NULLIF(TRIM(COALESCE(v_rec->>'marital_status', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'document_number', '')), ''),
        public.hr_safe_parse_date(v_rec->>'document_expiry'),
        NULLIF(TRIM(COALESCE(v_rec->>'nuit', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'inss_number', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'phone', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'whatsapp', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'email', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'province', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'city', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'address', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'job_title', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'department', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'direct_manager', '')), ''),
        public.hr_safe_parse_date(v_rec->>'hire_date'),
        COALESCE(NULLIF(TRIM(COALESCE(v_rec->>'contract_type', '')), ''), 'Efetivo'),
        NULLIF(TRIM(COALESCE(v_rec->>'work_location', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'work_schedule', '')), ''),
        v_status,
        public.hr_safe_parse_date(v_rec->>'contract_end_date'),
        public.hr_safe_parse_date(v_rec->>'probation_end_date'),
        public.hr_safe_parse_date(v_rec->>'termination_date'),
        NULLIF(TRIM(COALESCE(v_rec->>'notes', '')), '')
      )
      ON CONFLICT (company_id, employee_code) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        preferred_name = EXCLUDED.preferred_name,
        birth_date = EXCLUDED.birth_date,
        gender = EXCLUDED.gender,
        nationality = EXCLUDED.nationality,
        marital_status = EXCLUDED.marital_status,
        document_number = EXCLUDED.document_number,
        document_expiry = EXCLUDED.document_expiry,
        nuit = EXCLUDED.nuit,
        inss_number = EXCLUDED.inss_number,
        phone = EXCLUDED.phone,
        whatsapp = EXCLUDED.whatsapp,
        email = EXCLUDED.email,
        province = EXCLUDED.province,
        city = EXCLUDED.city,
        address = EXCLUDED.address,
        job_title = EXCLUDED.job_title,
        department = EXCLUDED.department,
        direct_manager = EXCLUDED.direct_manager,
        hire_date = EXCLUDED.hire_date,
        contract_type = EXCLUDED.contract_type,
        work_location = EXCLUDED.work_location,
        work_schedule = EXCLUDED.work_schedule,
        status = EXCLUDED.status,
        contract_end_date = EXCLUDED.contract_end_date,
        probation_end_date = EXCLUDED.probation_end_date,
        termination_date = EXCLUDED.termination_date,
        notes = EXCLUDED.notes,
        updated_at = NOW();

      v_rows_affected := v_rows_affected + 1;
    END LOOP;
  END IF;

  -- 2. Emergency contacts
  IF jsonb_typeof(p_payload->'emergency') = 'array' THEN
    FOR v_rec IN SELECT value FROM jsonb_array_elements(p_payload->'emergency')
    LOOP
      v_code := TRIM(COALESCE(v_rec->>'employee_code', ''));
      v_name := TRIM(COALESCE(v_rec->>'contact_name', ''));
      IF v_code = '' OR v_name = '' THEN CONTINUE; END IF;

      SELECT id INTO v_emp_id FROM public.hr_employees
      WHERE company_id = p_company_id AND employee_code = v_code LIMIT 1;
      IF v_emp_id IS NULL THEN CONTINUE; END IF;

      INSERT INTO public.hr_emergency_contacts (company_id, employee_id, contact_name, relationship, phone)
      VALUES (
        p_company_id,
        v_emp_id,
        v_name,
        NULLIF(TRIM(COALESCE(v_rec->>'relationship', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'phone', '')), '')
      )
      ON CONFLICT (employee_id) DO UPDATE SET
        contact_name = EXCLUDED.contact_name,
        relationship = EXCLUDED.relationship,
        phone = EXCLUDED.phone,
        updated_at = NOW();

      v_rows_affected := v_rows_affected + 1;
    END LOOP;
  END IF;

  -- 3. Education records
  IF jsonb_typeof(p_payload->'education') = 'array' THEN
    FOR v_rec IN SELECT value FROM jsonb_array_elements(p_payload->'education')
    LOOP
      v_code := TRIM(COALESCE(v_rec->>'employee_code', ''));
      IF v_code = '' THEN CONTINUE; END IF;

      SELECT id INTO v_emp_id FROM public.hr_employees
      WHERE company_id = p_company_id AND employee_code = v_code LIMIT 1;
      IF v_emp_id IS NULL THEN CONTINUE; END IF;

      INSERT INTO public.hr_education_records (
        company_id, employee_id, academic_level, institution, course_area,
        certificates, languages, previous_experience
      )
      VALUES (
        p_company_id,
        v_emp_id,
        NULLIF(TRIM(COALESCE(v_rec->>'academic_level', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'institution', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'course_area', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'certificates', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'languages', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'previous_experience', '')), '')
      )
      ON CONFLICT (employee_id) DO UPDATE SET
        academic_level = EXCLUDED.academic_level,
        institution = EXCLUDED.institution,
        course_area = EXCLUDED.course_area,
        certificates = EXCLUDED.certificates,
        languages = EXCLUDED.languages,
        previous_experience = EXCLUDED.previous_experience,
        updated_at = NOW();

      v_rows_affected := v_rows_affected + 1;
    END LOOP;
  END IF;

  -- 4. Documents checklist
  IF jsonb_typeof(p_payload->'documents') = 'array' THEN
    FOR v_rec IN SELECT value FROM jsonb_array_elements(p_payload->'documents')
    LOOP
      v_code := TRIM(COALESCE(v_rec->>'employee_code', ''));
      IF v_code = '' THEN CONTINUE; END IF;

      SELECT id INTO v_emp_id FROM public.hr_employees
      WHERE company_id = p_company_id AND employee_code = v_code LIMIT 1;
      IF v_emp_id IS NULL THEN CONTINUE; END IF;

      INSERT INTO public.hr_employee_documents (
        company_id, employee_id, has_bi, has_nuit, has_cv, has_certificates,
        has_photo, has_signed_contract, has_nda, has_consent, folder_url, last_verified_at
      )
      VALUES (
        p_company_id,
        v_emp_id,
        public.hr_safe_parse_bool(v_rec->>'has_bi'),
        public.hr_safe_parse_bool(v_rec->>'has_nuit'),
        public.hr_safe_parse_bool(v_rec->>'has_cv'),
        public.hr_safe_parse_bool(v_rec->>'has_certificates'),
        public.hr_safe_parse_bool(v_rec->>'has_photo'),
        public.hr_safe_parse_bool(v_rec->>'has_signed_contract'),
        public.hr_safe_parse_bool(v_rec->>'has_nda'),
        public.hr_safe_parse_bool(v_rec->>'has_consent'),
        NULLIF(TRIM(COALESCE(v_rec->>'folder_url', '')), ''),
        public.hr_safe_parse_date(v_rec->>'last_verified_at')
      )
      ON CONFLICT (employee_id) DO UPDATE SET
        has_bi = EXCLUDED.has_bi,
        has_nuit = EXCLUDED.has_nuit,
        has_cv = EXCLUDED.has_cv,
        has_certificates = EXCLUDED.has_certificates,
        has_photo = EXCLUDED.has_photo,
        has_signed_contract = EXCLUDED.has_signed_contract,
        has_nda = EXCLUDED.has_nda,
        has_consent = EXCLUDED.has_consent,
        folder_url = EXCLUDED.folder_url,
        last_verified_at = EXCLUDED.last_verified_at,
        updated_at = NOW();

      v_rows_affected := v_rows_affected + 1;
    END LOOP;
  END IF;

  -- 5. Payments
  IF jsonb_typeof(p_payload->'payments') = 'array' THEN
    FOR v_rec IN SELECT value FROM jsonb_array_elements(p_payload->'payments')
    LOOP
      v_code := TRIM(COALESCE(v_rec->>'employee_code', ''));
      IF v_code = '' THEN CONTINUE; END IF;

      SELECT id INTO v_emp_id FROM public.hr_employees
      WHERE company_id = p_company_id AND employee_code = v_code LIMIT 1;
      IF v_emp_id IS NULL THEN CONTINUE; END IF;

      INSERT INTO public.hr_employee_payments (
        company_id, employee_id, payment_method, bank_or_operator,
        account_number, base_salary, allowances
      )
      VALUES (
        p_company_id,
        v_emp_id,
        COALESCE(NULLIF(TRIM(COALESCE(v_rec->>'payment_method', '')), ''), 'Banco'),
        NULLIF(TRIM(COALESCE(v_rec->>'bank_or_operator', '')), ''),
        NULLIF(TRIM(COALESCE(v_rec->>'account_number', '')), ''),
        public.hr_safe_parse_num(v_rec->>'base_salary'),
        public.hr_safe_parse_num(v_rec->>'allowances')
      )
      ON CONFLICT (employee_id) DO UPDATE SET
        payment_method = EXCLUDED.payment_method,
        bank_or_operator = EXCLUDED.bank_or_operator,
        account_number = EXCLUDED.account_number,
        base_salary = EXCLUDED.base_salary,
        allowances = EXCLUDED.allowances,
        updated_at = NOW();

      v_rows_affected := v_rows_affected + 1;
    END LOOP;
  END IF;

  -- 6. Dependents
  IF jsonb_typeof(p_payload->'dependents') = 'array'
     AND COALESCE((p_payload->>'replace_dependents')::boolean, false) = true THEN
    FOR v_rec IN SELECT value FROM jsonb_array_elements(p_payload->'dependents')
    LOOP
      v_code := TRIM(COALESCE(v_rec->>'employee_code', ''));
      IF v_code = '' THEN CONTINUE; END IF;
      SELECT id INTO v_emp_id FROM public.hr_employees
      WHERE company_id = p_company_id AND employee_code = v_code LIMIT 1;
      IF v_emp_id IS NOT NULL AND NOT (v_emp_id = ANY(v_affected_dep_emp_ids)) THEN
        v_affected_dep_emp_ids := array_append(v_affected_dep_emp_ids, v_emp_id);
      END IF;
    END LOOP;

    IF array_length(v_affected_dep_emp_ids, 1) > 0 THEN
      DELETE FROM public.hr_dependents WHERE employee_id = ANY(v_affected_dep_emp_ids);
    END IF;

    FOR v_rec IN SELECT value FROM jsonb_array_elements(p_payload->'dependents')
    LOOP
      v_code := TRIM(COALESCE(v_rec->>'employee_code', ''));
      v_name := TRIM(COALESCE(v_rec->>'dependent_name', ''));
      IF v_code = '' OR v_name = '' THEN CONTINUE; END IF;

      SELECT id INTO v_emp_id FROM public.hr_employees
      WHERE company_id = p_company_id AND employee_code = v_code LIMIT 1;
      IF v_emp_id IS NULL THEN CONTINUE; END IF;

      INSERT INTO public.hr_dependents (company_id, employee_id, dependent_name, relationship, birth_date)
      VALUES (
        p_company_id,
        v_emp_id,
        v_name,
        NULLIF(TRIM(COALESCE(v_rec->>'relationship', '')), ''),
        public.hr_safe_parse_date(v_rec->>'birth_date')
      );
      v_rows_affected := v_rows_affected + 1;
    END LOOP;
  END IF;

  -- 7. Update sync status & log
  UPDATE public.hr_sheet_connections
  SET last_synced_at = NOW(),
      last_sync_direction = 'sheets_to_app',
      last_sync_status = 'success',
      last_error = NULL,
      updated_at = NOW()
  WHERE company_id = p_company_id;

  INSERT INTO public.hr_sheet_sync_logs (company_id, direction, status, rows_affected, summary)
  VALUES (
    p_company_id,
    'sheets_to_app',
    'success',
    v_rows_affected,
    format('Sincronizados %s registo(s) a partir de Google Sheets.', v_rows_affected)
  );

  RETURN jsonb_build_object('ok', true, 'rowsAffected', v_rows_affected);
END;
$$;

GRANT EXECUTE ON FUNCTION public.ingest_hr_sheets_webhook(UUID, TEXT, JSONB, BOOLEAN) TO anon, authenticated;
