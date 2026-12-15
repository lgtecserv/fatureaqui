-- ============================================================
-- FatureAqui — Migration 0044: Direct Client+SQL HR Profile Provisioning
-- Allows company owners (Business plan / Legacy active cycle) to create &
-- bind dedicated isolated HR user accounts cleanly even without deploying
-- external Edge Functions.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

ALTER TABLE public.hr_profiles
  ADD COLUMN IF NOT EXISTS claim_token TEXT,
  ADD COLUMN IF NOT EXISTS claim_expires_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.prepare_hr_profile_claim(
  p_company_id UUID,
  p_hr_name TEXT,
  p_hr_email TEXT,
  p_hr_phone TEXT DEFAULT NULL,
  p_pin TEXT DEFAULT NULL,
  p_strict_hr_only BOOLEAN DEFAULT true,
  p_restrict_salary_to_hr BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_owner_email TEXT;
  v_clean_name TEXT := TRIM(COALESCE(p_hr_name, ''));
  v_clean_email TEXT := LOWER(TRIM(COALESCE(p_hr_email, '')));
  v_existing public.hr_profiles%ROWTYPE;
  v_pin_hash TEXT;
  v_claim_token TEXT;
  v_saved public.hr_profiles%ROWTYPE;
  v_keep_hr_uid UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação necessária.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.companies c WHERE c.id = p_company_id AND c.user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'Apenas o proprietário da empresa pode configurar o Perfil de RH.';
  END IF;

  IF NOT public.company_has_business_access(p_company_id) THEN
    RAISE EXCEPTION 'O Perfil exclusivo de RH faz parte do Plano Business.';
  END IF;

  IF v_clean_name = '' OR v_clean_email = '' OR POSITION('@' IN v_clean_email) = 0 THEN
    RAISE EXCEPTION 'Preencha um nome e e-mail válido para o responsável de RH.';
  END IF;

  SELECT LOWER(COALESCE(email, '')) INTO v_owner_email
  FROM auth.users WHERE id = v_uid;

  IF v_owner_email = v_clean_email THEN
    RAISE EXCEPTION 'O e-mail do Perfil de RH deve ser diferente do e-mail principal da empresa.';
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

  v_claim_token := encode(gen_random_bytes(24), 'hex');
  v_keep_hr_uid := CASE
    WHEN v_existing.id IS NOT NULL AND LOWER(COALESCE(v_existing.hr_email, '')) = v_clean_email
      THEN v_existing.hr_user_id
    ELSE NULL
  END;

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
    created_by,
    claim_token,
    claim_expires_at
  )
  VALUES (
    p_company_id,
    v_keep_hr_uid,
    v_clean_name,
    v_clean_email,
    NULLIF(TRIM(COALESCE(p_hr_phone, '')), ''),
    COALESCE(p_strict_hr_only, true),
    COALESCE(p_restrict_salary_to_hr, true),
    v_pin_hash,
    (v_keep_hr_uid IS NOT NULL),
    v_uid,
    v_claim_token,
    NOW() + interval '10 minutes'
  )
  ON CONFLICT (company_id) DO UPDATE SET
    hr_user_id = CASE
      WHEN LOWER(COALESCE(hr_profiles.hr_email, '')) = EXCLUDED.hr_email THEN hr_profiles.hr_user_id
      ELSE NULL
    END,
    hr_name = EXCLUDED.hr_name,
    hr_email = EXCLUDED.hr_email,
    hr_phone = EXCLUDED.hr_phone,
    strict_hr_only = EXCLUDED.strict_hr_only,
    restrict_salary_to_hr = EXCLUDED.restrict_salary_to_hr,
    pin_hash = EXCLUDED.pin_hash,
    is_active = CASE
      WHEN LOWER(COALESCE(hr_profiles.hr_email, '')) = EXCLUDED.hr_email AND hr_profiles.hr_user_id IS NOT NULL THEN true
      ELSE false
    END,
    claim_token = EXCLUDED.claim_token,
    claim_expires_at = EXCLUDED.claim_expires_at,
    updated_at = NOW()
  RETURNING * INTO v_saved;

  RETURN jsonb_build_object(
    'claim_token', v_claim_token,
    'existing_hr_user_id', v_saved.hr_user_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_hr_profile_with_token(
  p_company_id UUID,
  p_claim_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_caller_email TEXT;
  v_profile public.hr_profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão de utilizador RH inválida.';
  END IF;

  SELECT LOWER(COALESCE(email, '')) INTO v_caller_email
  FROM auth.users WHERE id = v_uid;

  IF EXISTS (SELECT 1 FROM public.companies c WHERE c.user_id = v_uid) THEN
    RAISE EXCEPTION 'Este e-mail já pertence a uma empresa proprietária no FatureAqui.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.hr_profiles hp
    WHERE hp.hr_user_id = v_uid AND hp.company_id <> p_company_id
  ) THEN
    RAISE EXCEPTION 'Este utilizador já está associado ao RH de outra empresa.';
  END IF;

  SELECT * INTO v_profile
  FROM public.hr_profiles
  WHERE company_id = p_company_id
    AND claim_token IS NOT NULL
    AND claim_token = TRIM(COALESCE(p_claim_token, ''))
    AND claim_expires_at IS NOT NULL
    AND claim_expires_at > NOW()
    AND LOWER(COALESCE(hr_email, '')) = v_caller_email
  LIMIT 1;

  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'Token de ativação do Perfil de RH inválido ou expirado.';
  END IF;

  UPDATE public.hr_profiles
  SET
    hr_user_id = v_uid,
    claim_token = NULL,
    claim_expires_at = NULL,
    is_active = true,
    updated_at = NOW()
  WHERE id = v_profile.id
  RETURNING * INTO v_profile;

  RETURN (to_jsonb(v_profile) - 'pin_hash' - 'claim_token')
    || jsonb_build_object('has_pin', (v_profile.pin_hash IS NOT NULL AND LENGTH(v_profile.pin_hash) > 0));
END;
$$;

GRANT EXECUTE ON FUNCTION public.prepare_hr_profile_claim(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_hr_profile_with_token(UUID, TEXT) TO authenticated;
