-- ============================================================
-- FatureAqui — Migration 0042: HR Audit Hardening, Paused Account Safety,
-- SQL PIN Fallback RPCs, Scalable Auth Lookup, and Payroll Schedule RLS
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------
-- 1. Safe Auth Lookup Helper (Replaces 1000-user listUsers pagination limit)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.find_auth_user_id_by_email(p_email TEXT)
RETURNS UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT id
  FROM auth.users
  WHERE LOWER(COALESCE(email, '')) = LOWER(TRIM(COALESCE(p_email, '')))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.find_auth_user_id_by_email(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_auth_user_id_by_email(TEXT) TO service_role;

-- ------------------------------------------------------------
-- 2. Harden `get_my_painel_context()`:
--    - Omit `pin_hash` from client payload and return `has_pin: BOOLEAN`
--    - Detect paused HR accounts (`is_active = false`) cleanly so PainelLayout
--      never creates a duplicate company when HR access is paused
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_painel_context()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_company public.companies%ROWTYPE;
  v_hr_profile public.hr_profiles%ROWTYPE;
  v_safe_hr JSONB;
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

    IF v_hr_profile.id IS NOT NULL THEN
      v_safe_hr := (to_jsonb(v_hr_profile) - 'pin_hash')
        || jsonb_build_object('has_pin', (v_hr_profile.pin_hash IS NOT NULL AND LENGTH(v_hr_profile.pin_hash) > 0));
    ELSE
      v_safe_hr := NULL;
    END IF;

    RETURN jsonb_build_object(
      'role', 'owner',
      'is_paused', false,
      'company', to_jsonb(v_company),
      'hr_profile', v_safe_hr
    );
  END IF;

  -- Priority 2: Dedicated HR Profile User (active OR paused)
  SELECT * INTO v_hr_profile
  FROM public.hr_profiles
  WHERE hr_user_id = v_uid
  LIMIT 1;

  IF v_hr_profile.id IS NOT NULL THEN
    SELECT * INTO v_company
    FROM public.companies
    WHERE id = v_hr_profile.company_id
    LIMIT 1;

    IF v_company.id IS NOT NULL THEN
      v_safe_hr := (to_jsonb(v_hr_profile) - 'pin_hash')
        || jsonb_build_object('has_pin', (v_hr_profile.pin_hash IS NOT NULL AND LENGTH(v_hr_profile.pin_hash) > 0));

      RETURN jsonb_build_object(
        'role', 'hr_manager',
        'is_paused', NOT COALESCE(v_hr_profile.is_active, true),
        'company', to_jsonb(v_company),
        'hr_profile', v_safe_hr
      );
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_painel_context() TO authenticated;

-- ------------------------------------------------------------
-- 3. Native SQL PIN Verification & Settings Fallback (Works even offline from Edge Functions)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_hr_pin_rpc(p_company_id UUID, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.hr_profiles%ROWTYPE;
  v_is_owner BOOLEAN;
  v_computed TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_profile
  FROM public.hr_profiles
  WHERE company_id = p_company_id
  LIMIT 1;

  IF v_profile.id IS NULL THEN
    RETURN jsonb_build_object('valid', false, 'hasPin', false);
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.companies c WHERE c.id = p_company_id AND c.user_id = v_uid
  ) INTO v_is_owner;

  IF NOT v_is_owner AND v_profile.hr_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF v_profile.pin_hash IS NULL OR LENGTH(TRIM(v_profile.pin_hash)) = 0 THEN
    RETURN jsonb_build_object('valid', true, 'hasPin', false);
  END IF;

  v_computed := encode(
    sha256(('fatureaqui-hr-pin:' || p_company_id::text || ':' || TRIM(COALESCE(p_pin, '')))::bytea),
    'hex'
  );

  RETURN jsonb_build_object('valid', (v_computed = v_profile.pin_hash), 'hasPin', true);
END;
$$;

-- Owner fallback RPC to set PIN & access flags directly in Postgres
CREATE OR REPLACE FUNCTION public.set_hr_profile_pin_flags(
  p_company_id UUID,
  p_hr_name TEXT,
  p_hr_email TEXT,
  p_hr_phone TEXT DEFAULT NULL,
  p_pin TEXT DEFAULT NULL,
  p_strict_hr_only BOOLEAN DEFAULT false,
  p_restrict_salary_to_hr BOOLEAN DEFAULT true,
  p_is_active BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_owner_check BOOLEAN;
  v_pin_hash TEXT;
  v_existing public.hr_profiles%ROWTYPE;
  v_saved public.hr_profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.companies c WHERE c.id = p_company_id AND c.user_id = v_uid
  ) INTO v_owner_check;

  IF NOT v_owner_check THEN
    RAISE EXCEPTION 'Only company owner can configure HR profile';
  END IF;

  SELECT * INTO v_existing
  FROM public.hr_profiles
  WHERE company_id = p_company_id
  LIMIT 1;

  IF p_pin IS NOT NULL AND LENGTH(TRIM(p_pin)) > 0 THEN
    v_pin_hash := encode(
      sha256(('fatureaqui-hr-pin:' || p_company_id::text || ':' || TRIM(p_pin))::bytea),
      'hex'
    );
  ELSE
    v_pin_hash := v_existing.pin_hash;
  END IF;

  INSERT INTO public.hr_profiles (
    company_id,
    hr_user_id,
    hr_name,
    hr_email,
    hr_phone,
    strict_hr_only,
    restrict_salary_to_hr,
    pin_hash,
    is_active,
    created_by
  )
  VALUES (
    p_company_id,
    v_existing.hr_user_id,
    COALESCE(NULLIF(TRIM(p_hr_name), ''), v_existing.hr_name, 'Responsável RH'),
    LOWER(COALESCE(NULLIF(TRIM(p_hr_email), ''), v_existing.hr_email)),
    COALESCE(NULLIF(TRIM(p_hr_phone), ''), v_existing.hr_phone),
    COALESCE(p_strict_hr_only, v_existing.strict_hr_only, false),
    COALESCE(p_restrict_salary_to_hr, v_existing.restrict_salary_to_hr, true),
    v_pin_hash,
    COALESCE(p_is_active, true),
    v_uid
  )
  ON CONFLICT (company_id) DO UPDATE SET
    hr_name = EXCLUDED.hr_name,
    hr_email = COALESCE(EXCLUDED.hr_email, hr_profiles.hr_email),
    hr_phone = EXCLUDED.hr_phone,
    strict_hr_only = EXCLUDED.strict_hr_only,
    restrict_salary_to_hr = EXCLUDED.restrict_salary_to_hr,
    pin_hash = EXCLUDED.pin_hash,
    is_active = EXCLUDED.is_active
  RETURNING * INTO v_saved;

  RETURN (to_jsonb(v_saved) - 'pin_hash')
    || jsonb_build_object('has_pin', (v_saved.pin_hash IS NOT NULL AND LENGTH(v_saved.pin_hash) > 0));
END;
$$;

GRANT EXECUTE ON FUNCTION public.verify_hr_pin_rpc(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_hr_profile_pin_flags(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN, BOOLEAN) TO authenticated;

-- ------------------------------------------------------------
-- 4. Fix `payment_schedules` RLS for Dedicated HR Payroll Actions
--    (`.insert(...).select("id")` and recalculation updates require SELECT + UPDATE)
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "HR user can read payroll payment schedules" ON public.payment_schedules;
CREATE POLICY "HR user can read payroll payment schedules" ON public.payment_schedules
  FOR SELECT
  USING (
    public.get_hr_company_id_for_user(auth.uid()) = company_id
    AND category = 'salarios'
  );

DROP POLICY IF EXISTS "HR user can update payroll payment schedules" ON public.payment_schedules;
CREATE POLICY "HR user can update payroll payment schedules" ON public.payment_schedules
  FOR UPDATE
  USING (
    public.get_hr_company_id_for_user(auth.uid()) = company_id
    AND category = 'salarios'
  )
  WITH CHECK (
    public.get_hr_company_id_for_user(auth.uid()) = company_id
    AND category = 'salarios'
  );
