-- ============================================================
-- FatureAqui — Migration 0045: Strict HR Self-Security, HR Fiscal Toggle,
-- Finance Department (Expenses, Deductible VAT, Withholdings & State Tax Maps),
-- and Optional Isolated Finance Profile + PIN
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------
-- 1. HR Privacy Hardening & Self-Managed Security RPC
-- ------------------------------------------------------------
ALTER TABLE public.hr_profiles
  ADD COLUMN IF NOT EXISTS share_tax_maps_with_finance BOOLEAN NOT NULL DEFAULT false;

-- Prevent Company Owner from disabling strict_hr_only or overwriting HR PIN
-- once a dedicated isolated HR account owns the profile.
CREATE OR REPLACE FUNCTION public.set_hr_profile_pin_flags(
  p_company_id UUID,
  p_hr_name TEXT,
  p_hr_email TEXT,
  p_hr_phone TEXT DEFAULT NULL,
  p_pin TEXT DEFAULT NULL,
  p_strict_hr_only BOOLEAN DEFAULT true,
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
  v_existing public.hr_profiles%ROWTYPE;
  v_pin_hash TEXT;
  v_saved public.hr_profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação necessária.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.companies c WHERE c.id = p_company_id AND c.user_id = v_uid
  ) INTO v_owner_check;

  IF NOT v_owner_check THEN
    RAISE EXCEPTION 'Apenas o proprietário da empresa pode gerir o estado desta conta.';
  END IF;

  SELECT * INTO v_existing
  FROM public.hr_profiles
  WHERE company_id = p_company_id
  LIMIT 1;

  IF v_existing.id IS NOT NULL
     AND v_existing.hr_user_id IS NOT NULL
     AND v_existing.strict_hr_only = true
     AND v_uid <> v_existing.hr_user_id THEN
    IF p_strict_hr_only = false OR (p_pin IS NOT NULL AND LENGTH(TRIM(p_pin)) > 0) THEN
      RAISE EXCEPTION 'Privacidade estrita: apenas o próprio perfil de RH pode alterar o seu PIN ou autorizar partilhas.';
    END IF;
  END IF;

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
    COALESCE(p_strict_hr_only, v_existing.strict_hr_only, true),
    COALESCE(p_restrict_salary_to_hr, v_existing.restrict_salary_to_hr, true),
    v_pin_hash,
    COALESCE(p_is_active, true),
    v_uid
  )
  ON CONFLICT (company_id) DO UPDATE SET
    hr_name = EXCLUDED.hr_name,
    hr_email = COALESCE(EXCLUDED.hr_email, hr_profiles.hr_email),
    hr_phone = EXCLUDED.hr_phone,
    strict_hr_only = CASE
      WHEN hr_profiles.hr_user_id IS NOT NULL AND hr_profiles.strict_hr_only = true THEN true
      ELSE EXCLUDED.strict_hr_only
    END,
    restrict_salary_to_hr = EXCLUDED.restrict_salary_to_hr,
    pin_hash = EXCLUDED.pin_hash,
    is_active = EXCLUDED.is_active,
    updated_at = NOW()
  RETURNING * INTO v_saved;

  RETURN (to_jsonb(v_saved) - 'pin_hash' - 'claim_token')
    || jsonb_build_object('has_pin', (v_saved.pin_hash IS NOT NULL AND LENGTH(v_saved.pin_hash) > 0));
END;
$$;

CREATE OR REPLACE FUNCTION public.update_my_hr_security_settings(
  p_company_id UUID,
  p_current_pin TEXT DEFAULT NULL,
  p_new_pin TEXT DEFAULT NULL,
  p_clear_pin BOOLEAN DEFAULT false,
  p_share_tax_maps_with_finance BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.hr_profiles%ROWTYPE;
  v_is_hr BOOLEAN := false;
  v_is_owner BOOLEAN := false;
  v_cur_hash TEXT;
  v_next_pin_hash TEXT;
  v_want_pin_change BOOLEAN := false;
BEGIN
  IF v_uid IS NULL OR p_company_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação necessária.';
  END IF;

  SELECT * INTO v_profile
  FROM public.hr_profiles
  WHERE company_id = p_company_id
  LIMIT 1;

  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'Perfil de RH ainda não configurado.';
  END IF;

  v_is_hr := (v_profile.hr_user_id = v_uid AND v_profile.is_active = true);
  SELECT EXISTS (
    SELECT 1 FROM public.companies c WHERE c.id = p_company_id AND c.user_id = v_uid
  ) INTO v_is_owner;

  IF NOT v_is_hr THEN
    IF NOT (v_is_owner AND (v_profile.hr_user_id IS NULL OR v_profile.strict_hr_only = false)) THEN
      RAISE EXCEPTION 'Apenas o próprio responsável de RH pode alterar as senhas e privacidade do RH.';
    END IF;
  END IF;

  v_want_pin_change := COALESCE(p_clear_pin, false) OR (p_new_pin IS NOT NULL AND LENGTH(TRIM(p_new_pin)) > 0);
  v_next_pin_hash := v_profile.pin_hash;

  IF v_want_pin_change THEN
    IF v_profile.pin_hash IS NOT NULL AND LENGTH(v_profile.pin_hash) > 0 THEN
      v_cur_hash := encode(
        sha256(('fatureaqui-hr-pin:' || p_company_id::text || ':' || TRIM(COALESCE(p_current_pin, '')))::bytea),
        'hex'
      );
      IF v_cur_hash <> v_profile.pin_hash THEN
        RAISE EXCEPTION 'O PIN de segurança atual está incorreto.';
      END IF;
    END IF;

    IF COALESCE(p_clear_pin, false) THEN
      v_next_pin_hash := NULL;
    ELSE
      IF LENGTH(TRIM(p_new_pin)) < 4 OR LENGTH(TRIM(p_new_pin)) > 8 THEN
        RAISE EXCEPTION 'O novo PIN de segurança deve ter entre 4 e 8 dígitos.';
      END IF;
      v_next_pin_hash := encode(
        sha256(('fatureaqui-hr-pin:' || p_company_id::text || ':' || TRIM(p_new_pin))::bytea),
        'hex'
      );
    END IF;
  END IF;

  UPDATE public.hr_profiles
  SET
    pin_hash = v_next_pin_hash,
    share_tax_maps_with_finance = COALESCE(p_share_tax_maps_with_finance, share_tax_maps_with_finance),
    updated_at = NOW()
  WHERE id = v_profile.id
  RETURNING * INTO v_profile;

  RETURN (to_jsonb(v_profile) - 'pin_hash' - 'claim_token')
    || jsonb_build_object('has_pin', (v_profile.pin_hash IS NOT NULL AND LENGTH(v_profile.pin_hash) > 0));
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_my_hr_security_settings(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

-- ------------------------------------------------------------
-- 2. Dedicated Finance Profile (`finance_profiles`) + Access Helpers
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE CASCADE,
  finance_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  finance_name TEXT NOT NULL,
  finance_email TEXT NOT NULL,
  finance_phone TEXT,
  strict_finance_only BOOLEAN NOT NULL DEFAULT false,
  pin_hash TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  claim_token TEXT,
  claim_expires_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_finance_profiles_user
  ON public.finance_profiles (finance_user_id)
  WHERE finance_user_id IS NOT NULL AND is_active = true;

ALTER TABLE public.finance_profiles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_finance_only_user(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.finance_profiles fp
    WHERE fp.finance_user_id = p_user_id
      AND fp.is_active = true
      AND NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.user_id = p_user_id)
  );
$$;

CREATE OR REPLACE FUNCTION public.get_finance_company_id_for_user(p_user_id UUID)
RETURNS UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT company_id
  FROM public.finance_profiles
  WHERE finance_user_id = p_user_id
    AND is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.can_access_finance_company(p_company_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT (
    public.is_admin_user(p_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.finance_profiles fp
      WHERE fp.company_id = p_company_id
        AND fp.finance_user_id = p_user_id
        AND fp.is_active = true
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
        FROM public.finance_profiles fp
        WHERE fp.company_id = p_company_id
          AND fp.is_active = true
          AND fp.strict_finance_only = true
      )
    )
  );
$$;

DROP POLICY IF EXISTS "Company owner or Finance user can read finance_profiles" ON public.finance_profiles;
CREATE POLICY "Company owner or Finance user can read finance_profiles" ON public.finance_profiles
  FOR SELECT
  USING (
    auth.uid() = finance_user_id
    OR EXISTS (SELECT 1 FROM public.companies c WHERE c.id = finance_profiles.company_id AND c.user_id = auth.uid())
    OR public.is_admin_user(auth.uid())
  );

DROP POLICY IF EXISTS "Company owner can insert finance_profiles" ON public.finance_profiles;
CREATE POLICY "Company owner can insert finance_profiles" ON public.finance_profiles
  FOR INSERT
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.companies c WHERE c.id = finance_profiles.company_id AND c.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Company owner or Finance user can update finance_profiles" ON public.finance_profiles;
CREATE POLICY "Company owner or Finance user can update finance_profiles" ON public.finance_profiles
  FOR UPDATE
  USING (
    auth.uid() = finance_user_id
    OR EXISTS (SELECT 1 FROM public.companies c WHERE c.id = finance_profiles.company_id AND c.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Company owner can delete finance_profiles" ON public.finance_profiles;
CREATE POLICY "Company owner can delete finance_profiles" ON public.finance_profiles
  FOR DELETE
  USING (
    EXISTS (SELECT 1 FROM public.companies c WHERE c.id = finance_profiles.company_id AND c.user_id = auth.uid())
  );

-- ------------------------------------------------------------
-- 3. Finance Expenses & Deductible VAT / Source Withholdings (`finance_expenses`)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_expenses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL,
  supplier_nuit TEXT,
  invoice_number TEXT,
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  category TEXT NOT NULL DEFAULT 'compras_mercadoria' CHECK (
    category IN (
      'compras_mercadoria',
      'servicos_terceiros',
      'renda',
      'agua_energia',
      'telecomunicacoes',
      'combustivel',
      'impostos_taxas',
      'manutencao',
      'outros'
    )
  ),
  description TEXT NOT NULL,
  subtotal_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
  has_iva BOOLEAN NOT NULL DEFAULT true,
  iva_rate NUMERIC(5, 2) NOT NULL DEFAULT 16 CHECK (iva_rate >= 0),
  iva_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (iva_amount >= 0),
  has_retencao BOOLEAN NOT NULL DEFAULT false,
  retencao_rate NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (retencao_rate >= 0),
  retencao_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (retencao_amount >= 0),
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  payment_method TEXT NOT NULL DEFAULT 'transferencia',
  status TEXT NOT NULL DEFAULT 'pago' CHECK (status IN ('pago', 'pendente')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_finance_expenses_company_date
  ON public.finance_expenses (company_id, expense_date DESC);

ALTER TABLE public.finance_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authorized finance users can manage finance_expenses" ON public.finance_expenses;
CREATE POLICY "Authorized finance users can manage finance_expenses" ON public.finance_expenses
  FOR ALL
  USING (public.can_access_finance_company(company_id, auth.uid()))
  WITH CHECK (public.can_access_finance_company(company_id, auth.uid()));

-- Allow dedicated Finance users to inspect company sales, items, suppliers & fiscal obligations
DROP POLICY IF EXISTS "Finance user can read company documents" ON public.documents;
CREATE POLICY "Finance user can read company documents" ON public.documents
  FOR SELECT
  USING (public.get_finance_company_id_for_user(auth.uid()) = company_id);

DROP POLICY IF EXISTS "Finance user can read company document items" ON public.document_items;
CREATE POLICY "Finance user can read company document items" ON public.document_items
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_items.document_id
        AND public.get_finance_company_id_for_user(auth.uid()) = d.company_id
    )
  );

DROP POLICY IF EXISTS "Finance user can read company clients" ON public.clients;
CREATE POLICY "Finance user can read company clients" ON public.clients
  FOR SELECT
  USING (public.get_finance_company_id_for_user(auth.uid()) = company_id);

DROP POLICY IF EXISTS "Finance user can read company suppliers" ON public.suppliers;
CREATE POLICY "Finance user can read company suppliers" ON public.suppliers
  FOR SELECT
  USING (public.get_finance_company_id_for_user(auth.uid()) = company_id);

DROP POLICY IF EXISTS "Finance user can read company purchase orders" ON public.purchase_orders;
CREATE POLICY "Finance user can read company purchase orders" ON public.purchase_orders
  FOR SELECT
  USING (public.get_finance_company_id_for_user(auth.uid()) = company_id);

DROP POLICY IF EXISTS "Finance user can read company subscription" ON public.subscriptions;
CREATE POLICY "Finance user can read company subscription" ON public.subscriptions
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.companies c
      JOIN public.finance_profiles fp ON fp.company_id = c.id
      WHERE c.user_id = subscriptions.user_id
        AND fp.finance_user_id = auth.uid()
        AND fp.is_active = true
    )
  );

DROP POLICY IF EXISTS "Finance user can read payment schedules" ON public.payment_schedules;
CREATE POLICY "Finance user can read payment schedules" ON public.payment_schedules
  FOR SELECT
  USING (
    public.get_finance_company_id_for_user(auth.uid()) = company_id
    AND (
      category <> 'salarios'
      OR NOT EXISTS (
        SELECT 1 FROM public.hr_profiles hp
        WHERE hp.company_id = payment_schedules.company_id
          AND hp.is_active = true
          AND hp.strict_hr_only = true
      )
    )
  );

DROP POLICY IF EXISTS "Finance user can insert non-salary payment schedules" ON public.payment_schedules;
CREATE POLICY "Finance user can insert non-salary payment schedules" ON public.payment_schedules
  FOR INSERT
  WITH CHECK (
    public.get_finance_company_id_for_user(auth.uid()) = company_id
    AND category <> 'salarios'
  );

DROP POLICY IF EXISTS "Finance user can update non-salary payment schedules" ON public.payment_schedules;
CREATE POLICY "Finance user can update non-salary payment schedules" ON public.payment_schedules
  FOR UPDATE
  USING (
    public.get_finance_company_id_for_user(auth.uid()) = company_id
    AND category <> 'salarios'
  );

-- Enforce Plano Business on Finance modules too
DO $$
BEGIN
  IF to_regclass('public.finance_expenses') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS tr_enforce_business_finance_expenses ON public.finance_expenses';
    EXECUTE 'CREATE TRIGGER tr_enforce_business_finance_expenses BEFORE INSERT ON public.finance_expenses FOR EACH ROW EXECUTE FUNCTION public.tr_fn_enforce_business_plan_insert()';
  END IF;

  IF to_regclass('public.finance_profiles') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS tr_enforce_business_finance_profiles ON public.finance_profiles';
    EXECUTE 'CREATE TRIGGER tr_enforce_business_finance_profiles BEFORE INSERT ON public.finance_profiles FOR EACH ROW EXECUTE FUNCTION public.tr_fn_enforce_business_plan_insert()';
  END IF;
END $$;

-- ------------------------------------------------------------
-- 4. Update `get_my_painel_context()` for Owner, HR Manager & Finance Manager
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
  v_fin_profile public.finance_profiles%ROWTYPE;
  v_safe_hr JSONB := NULL;
  v_safe_fin JSONB := NULL;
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
    SELECT * INTO v_hr_profile FROM public.hr_profiles WHERE company_id = v_company.id LIMIT 1;
    SELECT * INTO v_fin_profile FROM public.finance_profiles WHERE company_id = v_company.id LIMIT 1;

    IF v_hr_profile.id IS NOT NULL THEN
      v_safe_hr := (to_jsonb(v_hr_profile) - 'pin_hash' - 'claim_token')
        || jsonb_build_object('has_pin', (v_hr_profile.pin_hash IS NOT NULL AND LENGTH(v_hr_profile.pin_hash) > 0));
    END IF;

    IF v_fin_profile.id IS NOT NULL THEN
      v_safe_fin := (to_jsonb(v_fin_profile) - 'pin_hash' - 'claim_token')
        || jsonb_build_object('has_pin', (v_fin_profile.pin_hash IS NOT NULL AND LENGTH(v_fin_profile.pin_hash) > 0));
    END IF;

    RETURN jsonb_build_object(
      'role', 'owner',
      'is_paused', false,
      'company', to_jsonb(v_company),
      'hr_profile', v_safe_hr,
      'finance_profile', v_safe_fin
    );
  END IF;

  -- Priority 2: Dedicated HR Profile User (active OR paused)
  SELECT * INTO v_hr_profile
  FROM public.hr_profiles
  WHERE hr_user_id = v_uid
  LIMIT 1;

  IF v_hr_profile.id IS NOT NULL THEN
    SELECT * INTO v_company FROM public.companies WHERE id = v_hr_profile.company_id LIMIT 1;
    IF v_company.id IS NOT NULL THEN
      v_safe_hr := (to_jsonb(v_hr_profile) - 'pin_hash' - 'claim_token')
        || jsonb_build_object('has_pin', (v_hr_profile.pin_hash IS NOT NULL AND LENGTH(v_hr_profile.pin_hash) > 0));

      RETURN jsonb_build_object(
        'role', 'hr_manager',
        'is_paused', NOT COALESCE(v_hr_profile.is_active, true),
        'company', to_jsonb(v_company),
        'hr_profile', v_safe_hr,
        'finance_profile', NULL
      );
    END IF;
  END IF;

  -- Priority 3: Dedicated Finance Profile User (active OR paused)
  SELECT * INTO v_fin_profile
  FROM public.finance_profiles
  WHERE finance_user_id = v_uid
  LIMIT 1;

  IF v_fin_profile.id IS NOT NULL THEN
    SELECT * INTO v_company FROM public.companies WHERE id = v_fin_profile.company_id LIMIT 1;
    IF v_company.id IS NOT NULL THEN
      v_safe_fin := (to_jsonb(v_fin_profile) - 'pin_hash' - 'claim_token')
        || jsonb_build_object('has_pin', (v_fin_profile.pin_hash IS NOT NULL AND LENGTH(v_fin_profile.pin_hash) > 0));

      RETURN jsonb_build_object(
        'role', 'finance_manager',
        'is_paused', NOT COALESCE(v_fin_profile.is_active, true),
        'company', to_jsonb(v_company),
        'hr_profile', NULL,
        'finance_profile', v_safe_fin
      );
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

-- ------------------------------------------------------------
-- 5. Finance Account Claim & Security RPCs (Zero Edge Function Needed)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prepare_finance_profile_claim(
  p_company_id UUID,
  p_finance_name TEXT,
  p_finance_email TEXT,
  p_finance_phone TEXT DEFAULT NULL,
  p_pin TEXT DEFAULT NULL,
  p_strict_finance_only BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_owner_email TEXT;
  v_clean_name TEXT := TRIM(COALESCE(p_finance_name, ''));
  v_clean_email TEXT := LOWER(TRIM(COALESCE(p_finance_email, '')));
  v_existing public.finance_profiles%ROWTYPE;
  v_pin_hash TEXT;
  v_claim_token TEXT;
  v_saved public.finance_profiles%ROWTYPE;
  v_keep_fin_uid UUID;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Autenticação necessária.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_company_id AND c.user_id = v_uid) THEN
    RAISE EXCEPTION 'Apenas o proprietário da empresa pode configurar o Perfil de Finanças.';
  END IF;
  IF NOT public.company_has_business_access(p_company_id) THEN
    RAISE EXCEPTION 'O Perfil exclusivo de Finanças faz parte do Plano Business.';
  END IF;
  IF v_clean_name = '' OR v_clean_email = '' OR POSITION('@' IN v_clean_email) = 0 THEN
    RAISE EXCEPTION 'Preencha um nome e e-mail válido para o responsável de Finanças.';
  END IF;

  SELECT LOWER(COALESCE(email, '')) INTO v_owner_email FROM auth.users WHERE id = v_uid;
  IF v_owner_email = v_clean_email THEN
    RAISE EXCEPTION 'O e-mail do Perfil de Finanças deve ser diferente do e-mail principal da empresa.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.hr_profiles hp WHERE hp.company_id = p_company_id AND LOWER(hp.hr_email) = v_clean_email) THEN
    RAISE EXCEPTION 'Este e-mail já pertence ao Perfil de Recursos Humanos. Utilize um e-mail exclusivo para Finanças.';
  END IF;

  SELECT * INTO v_existing FROM public.finance_profiles WHERE company_id = p_company_id LIMIT 1;

  IF v_existing.id IS NOT NULL
     AND v_existing.finance_user_id IS NOT NULL
     AND v_existing.strict_finance_only = true THEN
    RAISE EXCEPTION 'Em modo exclusivo, apenas a própria conta de Finanças pode alterar o seu PIN ou definições de sigilo.';
  END IF;

  IF p_pin IS NOT NULL AND LENGTH(TRIM(p_pin)) > 0 THEN
    v_pin_hash := encode(sha256(('fatureaqui-finance-pin:' || p_company_id::text || ':' || TRIM(p_pin))::bytea), 'hex');
  ELSE
    v_pin_hash := v_existing.pin_hash;
  END IF;

  v_claim_token := encode(gen_random_bytes(24), 'hex');
  v_keep_fin_uid := CASE
    WHEN v_existing.id IS NOT NULL AND LOWER(COALESCE(v_existing.finance_email, '')) = v_clean_email
      THEN v_existing.finance_user_id
    ELSE NULL
  END;

  INSERT INTO public.finance_profiles (
    company_id, finance_user_id, finance_name, finance_email, finance_phone,
    strict_finance_only, pin_hash, is_active, created_by, claim_token, claim_expires_at
  )
  VALUES (
    p_company_id, v_keep_fin_uid, v_clean_name, v_clean_email,
    NULLIF(TRIM(COALESCE(p_finance_phone, '')), ''),
    COALESCE(p_strict_finance_only, true), v_pin_hash, (v_keep_fin_uid IS NOT NULL),
    v_uid, v_claim_token, NOW() + interval '10 minutes'
  )
  ON CONFLICT (company_id) DO UPDATE SET
    finance_user_id = CASE
      WHEN LOWER(COALESCE(finance_profiles.finance_email, '')) = EXCLUDED.finance_email THEN finance_profiles.finance_user_id
      ELSE NULL
    END,
    finance_name = EXCLUDED.finance_name,
    finance_email = EXCLUDED.finance_email,
    finance_phone = EXCLUDED.finance_phone,
    strict_finance_only = EXCLUDED.strict_finance_only,
    pin_hash = EXCLUDED.pin_hash,
    is_active = CASE
      WHEN LOWER(COALESCE(finance_profiles.finance_email, '')) = EXCLUDED.finance_email AND finance_profiles.finance_user_id IS NOT NULL THEN true
      ELSE false
    END,
    claim_token = EXCLUDED.claim_token,
    claim_expires_at = EXCLUDED.claim_expires_at,
    updated_at = NOW()
  RETURNING * INTO v_saved;

  RETURN jsonb_build_object('claim_token', v_claim_token, 'existing_finance_user_id', v_saved.finance_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_finance_profile_with_token(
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
  v_profile public.finance_profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sessão inválida.'; END IF;

  SELECT LOWER(COALESCE(email, '')) INTO v_caller_email FROM auth.users WHERE id = v_uid;

  IF EXISTS (SELECT 1 FROM public.companies c WHERE c.user_id = v_uid) THEN
    RAISE EXCEPTION 'Este e-mail já pertence a uma empresa proprietária.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hr_profiles hp WHERE hp.hr_user_id = v_uid) THEN
    RAISE EXCEPTION 'Este utilizador já está vinculado a um Perfil de RH.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.finance_profiles fp WHERE fp.finance_user_id = v_uid AND fp.company_id <> p_company_id) THEN
    RAISE EXCEPTION 'Este utilizador já pertence às Finanças de outra empresa.';
  END IF;

  SELECT * INTO v_profile
  FROM public.finance_profiles
  WHERE company_id = p_company_id
    AND claim_token IS NOT NULL
    AND claim_token = TRIM(COALESCE(p_claim_token, ''))
    AND claim_expires_at IS NOT NULL
    AND claim_expires_at > NOW()
    AND LOWER(COALESCE(finance_email, '')) = v_caller_email
  LIMIT 1;

  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'Token de ativação do Perfil de Finanças inválido ou expirado.';
  END IF;

  UPDATE public.finance_profiles
  SET finance_user_id = v_uid, claim_token = NULL, claim_expires_at = NULL, is_active = true, updated_at = NOW()
  WHERE id = v_profile.id
  RETURNING * INTO v_profile;

  RETURN (to_jsonb(v_profile) - 'pin_hash' - 'claim_token')
    || jsonb_build_object('has_pin', (v_profile.pin_hash IS NOT NULL AND LENGTH(v_profile.pin_hash) > 0));
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_finance_pin_rpc(
  p_company_id UUID,
  p_pin TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.finance_profiles%ROWTYPE;
  v_computed TEXT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Autenticação necessária.'; END IF;

  SELECT * INTO v_profile FROM public.finance_profiles WHERE company_id = p_company_id LIMIT 1;
  IF v_profile.id IS NULL THEN RETURN jsonb_build_object('valid', false, 'hasPin', false); END IF;

  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_company_id AND c.user_id = v_uid)
     AND v_profile.finance_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Sem permissão.';
  END IF;

  IF v_profile.pin_hash IS NULL OR LENGTH(TRIM(v_profile.pin_hash)) = 0 THEN
    RETURN jsonb_build_object('valid', true, 'hasPin', false);
  END IF;

  v_computed := encode(sha256(('fatureaqui-finance-pin:' || p_company_id::text || ':' || TRIM(COALESCE(p_pin, '')))::bytea), 'hex');
  RETURN jsonb_build_object('valid', (v_computed = v_profile.pin_hash), 'hasPin', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_my_finance_security_settings(
  p_company_id UUID,
  p_current_pin TEXT DEFAULT NULL,
  p_new_pin TEXT DEFAULT NULL,
  p_clear_pin BOOLEAN DEFAULT false,
  p_is_active BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.finance_profiles%ROWTYPE;
  v_is_fin BOOLEAN := false;
  v_is_owner BOOLEAN := false;
  v_cur_hash TEXT;
  v_next_pin_hash TEXT;
  v_want_pin_change BOOLEAN := false;
BEGIN
  IF v_uid IS NULL OR p_company_id IS NULL THEN RAISE EXCEPTION 'Autenticação necessária.'; END IF;

  SELECT * INTO v_profile FROM public.finance_profiles WHERE company_id = p_company_id LIMIT 1;
  IF v_profile.id IS NULL THEN RAISE EXCEPTION 'Perfil de Finanças não configurado.'; END IF;

  v_is_fin := (v_profile.finance_user_id = v_uid AND v_profile.is_active = true);
  SELECT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_company_id AND c.user_id = v_uid) INTO v_is_owner;

  IF NOT v_is_fin AND NOT v_is_owner THEN
    RAISE EXCEPTION 'Sem permissão.';
  END IF;

  -- Owner can pause/reactivate isolated Finance user, but only Finance user edits their secret PIN when strict_finance_only = true
  IF v_is_owner AND NOT v_is_fin AND v_profile.finance_user_id IS NOT NULL AND v_profile.strict_finance_only = true THEN
    IF p_is_active IS NOT NULL THEN
      UPDATE public.finance_profiles SET is_active = p_is_active, updated_at = NOW() WHERE id = v_profile.id RETURNING * INTO v_profile;
      RETURN (to_jsonb(v_profile) - 'pin_hash' - 'claim_token')
        || jsonb_build_object('has_pin', (v_profile.pin_hash IS NOT NULL AND LENGTH(v_profile.pin_hash) > 0));
    END IF;
    RAISE EXCEPTION 'Apenas o responsável de Finanças pode alterar o PIN de segurança.';
  END IF;

  v_want_pin_change := COALESCE(p_clear_pin, false) OR (p_new_pin IS NOT NULL AND LENGTH(TRIM(p_new_pin)) > 0);
  v_next_pin_hash := v_profile.pin_hash;

  IF v_want_pin_change THEN
    IF v_profile.pin_hash IS NOT NULL AND LENGTH(v_profile.pin_hash) > 0 THEN
      v_cur_hash := encode(sha256(('fatureaqui-finance-pin:' || p_company_id::text || ':' || TRIM(COALESCE(p_current_pin, '')))::bytea), 'hex');
      IF v_cur_hash <> v_profile.pin_hash THEN
        RAISE EXCEPTION 'O PIN de segurança atual está incorreto.';
      END IF;
    END IF;
    IF COALESCE(p_clear_pin, false) THEN
      v_next_pin_hash := NULL;
    ELSE
      IF LENGTH(TRIM(p_new_pin)) < 4 OR LENGTH(TRIM(p_new_pin)) > 8 THEN
        RAISE EXCEPTION 'O PIN deve ter entre 4 e 8 dígitos.';
      END IF;
      v_next_pin_hash := encode(sha256(('fatureaqui-finance-pin:' || p_company_id::text || ':' || TRIM(p_new_pin))::bytea), 'hex');
    END IF;
  END IF;

  UPDATE public.finance_profiles
  SET pin_hash = v_next_pin_hash,
      is_active = COALESCE(p_is_active, is_active),
      updated_at = NOW()
  WHERE id = v_profile.id
  RETURNING * INTO v_profile;

  RETURN (to_jsonb(v_profile) - 'pin_hash' - 'claim_token')
    || jsonb_build_object('has_pin', (v_profile.pin_hash IS NOT NULL AND LENGTH(v_profile.pin_hash) > 0));
END;
$$;

GRANT EXECUTE ON FUNCTION public.prepare_finance_profile_claim(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_finance_profile_with_token(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_finance_pin_rpc(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_finance_security_settings(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

-- ------------------------------------------------------------
-- 6. Privacy-Safe Payroll Fiscal Summary RPC (IRPS & INSS for State Reports)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_company_payroll_fiscal_summary(
  p_company_id UUID,
  p_year INTEGER,
  p_month INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_run public.hr_payroll_runs%ROWTYPE;
  v_hr public.hr_profiles%ROWTYPE;
  v_can_nominative BOOLEAN := false;
  v_emp_count INTEGER := 0;
  v_items JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR p_company_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação necessária.';
  END IF;

  IF NOT public.can_access_finance_company(p_company_id, v_uid)
     AND NOT public.can_access_hr_company(p_company_id, v_uid) THEN
    RAISE EXCEPTION 'Sem permissão para aceder aos totais fiscais desta empresa.';
  END IF;

  SELECT * INTO v_run
  FROM public.hr_payroll_runs
  WHERE company_id = p_company_id
    AND period_year = p_year
    AND period_month = p_month
  LIMIT 1;

  IF v_run.id IS NULL THEN
    RETURN jsonb_build_object(
      'has_run', false,
      'nominative_shared', false,
      'employee_count', 0,
      'total_gross', 0,
      'total_inss_employee', 0,
      'total_inss_employer', 0,
      'total_irps', 0,
      'total_net', 0,
      'status', NULL,
      'items', '[]'::jsonb
    );
  END IF;

  SELECT COUNT(*) INTO v_emp_count
  FROM public.hr_payroll_items
  WHERE payroll_run_id = v_run.id;

  SELECT * INTO v_hr
  FROM public.hr_profiles
  WHERE company_id = p_company_id
  LIMIT 1;

  v_can_nominative := (
    public.can_access_hr_salaries(p_company_id, v_uid)
    OR COALESCE(v_hr.share_tax_maps_with_finance, false)
    OR v_hr.id IS NULL
    OR v_hr.is_active = false
  );

  IF v_can_nominative THEN
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'employee_code', i.employee_code,
        'employee_name', i.employee_name,
        'nuit', e.nuit,
        'inss_number', e.inss_number,
        'gross_salary', i.gross_salary,
        'inss_employee', i.inss_employee,
        'inss_employer', i.inss_employer,
        'irps_amount', i.irps_amount,
        'net_salary', i.net_salary
      ) ORDER BY i.employee_code
    ), '[]'::jsonb)
    INTO v_items
    FROM public.hr_payroll_items i
    LEFT JOIN public.hr_employees e ON e.id = i.employee_id
    WHERE i.payroll_run_id = v_run.id;
  END IF;

  RETURN jsonb_build_object(
    'has_run', true,
    'nominative_shared', v_can_nominative,
    'employee_count', v_emp_count,
    'total_gross', v_run.total_gross,
    'total_inss_employee', v_run.total_inss_employee,
    'total_inss_employer', v_run.total_inss_employer,
    'total_irps', v_run.total_irps,
    'total_net', v_run.total_net,
    'status', v_run.status,
    'items', v_items
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_company_payroll_fiscal_summary(UUID, INTEGER, INTEGER) TO authenticated;

-- ------------------------------------------------------------
-- 7. Register 'finance' in Business Modules & Enable Realtime
-- ------------------------------------------------------------
ALTER TABLE public.system_settings
  ALTER COLUMN business_modules SET DEFAULT '["hr","contracts_ai","finance"]'::jsonb;

UPDATE public.system_settings
SET business_modules = '["hr","contracts_ai","finance"]'::jsonb,
    updated_at = NOW()
WHERE id = '00000000-0000-0000-0000-000000000001'
  AND NOT (COALESCE(business_modules, '[]'::jsonb) ? 'finance');

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['hr_profiles', 'finance_profiles', 'finance_expenses']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'Realtime skip: %', SQLERRM;
END $$;
