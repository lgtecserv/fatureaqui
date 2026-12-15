-- ============================================================
-- FatureAqui — Migration 0043: Dual Paid Plans (Pro & Business),
-- 7-Day Free Trial, Legacy Current-Cycle Access, Anti-Downgrade Guard,
-- Admin Management RPCs, and Real-Time Pricing Sync
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ------------------------------------------------------------
-- 1. Upgrade `public.system_settings` with Dual-Plan & Real-Time Metadata
-- ------------------------------------------------------------
ALTER TABLE public.system_settings
  ALTER COLUMN pro_price SET DEFAULT 599.00,
  ALTER COLUMN trial_days SET DEFAULT 7;

ALTER TABLE public.system_settings
  ADD COLUMN IF NOT EXISTS business_price DECIMAL(12, 2) NOT NULL DEFAULT 1500.00,
  ADD COLUMN IF NOT EXISTS free_plan_name TEXT NOT NULL DEFAULT 'Teste Grátis',
  ADD COLUMN IF NOT EXISTS free_plan_description TEXT NOT NULL DEFAULT 'Experimente a faturação certificada pela AT e a gestão essencial do seu negócio.',
  ADD COLUMN IF NOT EXISTS pro_plan_name TEXT NOT NULL DEFAULT 'Plano Pro',
  ADD COLUMN IF NOT EXISTS pro_plan_description TEXT NOT NULL DEFAULT 'Faturação ilimitada, controlo de stock, agenda de cobranças e API para empresas em crescimento.',
  ADD COLUMN IF NOT EXISTS business_plan_name TEXT NOT NULL DEFAULT 'Plano Business',
  ADD COLUMN IF NOT EXISTS business_plan_description TEXT NOT NULL DEFAULT 'Gestão empresarial completa com Recursos Humanos, Contratos Jurídicos (IA) e recursos exclusivos.',
  ADD COLUMN IF NOT EXISTS pro_plan_features JSONB NOT NULL DEFAULT '["Documentos e faturas ilimitadas","Todos os 7 tipos de documentos fiscais (AT)","Gestão de clientes, fornecedores e compras","Armazéns, stock e lotes com alertas","Agenda de cobranças, pagamentos e lembretes","Modelos de fatura premium e PDF 4K","Chaves de API, Webhooks e suporte prioritário"]'::jsonb,
  ADD COLUMN IF NOT EXISTS business_plan_features JSONB NOT NULL DEFAULT '["Tudo incluído no Plano Pro","Módulo completo de Recursos Humanos (RH)","Folha salarial, férias, faltas, INSS e alertas","Perfil exclusivo de RH com e-mail, senha e PIN","Importação Excel & Google Sheets bidirecional","Contratos & Acordos jurídicos com IA (PDF/Word)","Suporte VIP e futuras funções empresariais"]'::jsonb,
  ADD COLUMN IF NOT EXISTS business_modules JSONB NOT NULL DEFAULT '["hr","contracts_ai"]'::jsonb;

-- Ensure singleton defaults reflect 599 MT Pro, 1500 MT Business, and 7-day trial
INSERT INTO public.system_settings (id, pro_price, business_price, trial_days)
VALUES ('00000000-0000-0000-0000-000000000001', 599.00, 1500.00, 7)
ON CONFLICT (id) DO NOTHING;

UPDATE public.system_settings
SET
  pro_price = CASE WHEN pro_price IS NULL OR pro_price = 499.00 THEN 599.00 ELSE pro_price END,
  business_price = COALESCE(business_price, 1500.00),
  trial_days = CASE WHEN trial_days IS NULL OR trial_days IN (0, 30) THEN 7 ELSE trial_days END,
  updated_at = NOW()
WHERE id = '00000000-0000-0000-0000-000000000001';

-- ------------------------------------------------------------
-- 2. Add New Columns to `public.subscriptions` First (Required Before New Trigger)
-- ------------------------------------------------------------
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS legacy_full_access_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS has_ever_activated_business BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS requested_plan_type TEXT,
  ADD COLUMN IF NOT EXISTS pending_receipt_url TEXT,
  ADD COLUMN IF NOT EXISTS pending_notes TEXT,
  ADD COLUMN IF NOT EXISTS pending_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_rejection_at TIMESTAMPTZ;

-- ------------------------------------------------------------
-- 3. Unified Admin Check & System Settings Admin RLS Update
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin_user(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users
    WHERE id = p_user_id
      AND LOWER(COALESCE(email, '')) IN ('lgtecserv@gmail.com', 'lgtecserv.com@gmail.com')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_current_request_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT (
    LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('lgtecserv@gmail.com', 'lgtecserv.com@gmail.com')
    OR (auth.uid() IS NOT NULL AND public.is_admin_user(auth.uid()))
    OR (
      auth.uid() IS NULL
      AND auth.jwt() IS NULL
      AND current_user NOT IN ('anon', 'authenticated')
    )
  );
$$;

DROP POLICY IF EXISTS "Admins can update system settings" ON public.system_settings;
CREATE POLICY "Admins can update system settings" ON public.system_settings
  FOR UPDATE
  USING (public.is_current_request_admin())
  WITH CHECK (public.is_current_request_admin());

DROP POLICY IF EXISTS "Admins can insert system settings" ON public.system_settings;
CREATE POLICY "Admins can insert system settings" ON public.system_settings
  FOR INSERT
  WITH CHECK (public.is_current_request_admin());

DROP POLICY IF EXISTS "Admins can view all subscriptions" ON public.subscriptions;
CREATE POLICY "Admins can view all subscriptions" ON public.subscriptions
  FOR ALL
  USING (public.is_current_request_admin())
  WITH CHECK (public.is_current_request_admin());

-- ------------------------------------------------------------
-- 4. Security Trigger on `public.subscriptions` (Replaces 0017 BEFORE Backfill!)
--    - Blocks unauthorized activation or date tampering
--    - Blocks non-admin Business -> Pro downgrade (Security Margin)
--    - Allows active Pro users to submit upgrade receipts to Business safely
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_subscription_security()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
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
      IF v_new_plan IN ('pro', 'business') AND v_new_status IN ('ativo', 'active') THEN
        RAISE EXCEPTION 'Acesso negado: não pode ativar um plano pago sem aprovação do administrador.';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.valid_until IS DISTINCT FROM OLD.valid_until THEN
        RAISE EXCEPTION 'Acesso negado: utilizadores não podem alterar a validade da subscrição.';
      END IF;

      IF NEW.legacy_full_access_until IS DISTINCT FROM OLD.legacy_full_access_until THEN
        RAISE EXCEPTION 'Acesso negado: utilizadores não podem alterar o período de acesso legado.';
      END IF;

      -- STRICT SECURITY MARGIN: Activated Business accounts cannot downgrade to Pro on their own
      IF (v_old_plan = 'business' AND (v_old_status IN ('ativo', 'active') OR COALESCE(OLD.has_ever_activated_business, false))) THEN
        IF v_new_plan <> 'business' OR v_req_plan = 'pro' THEN
          RAISE EXCEPTION 'Margem de segurança: empresas no Plano Business (plano superior) não podem regressar ao Plano Pro.';
        END IF;
      END IF;

      -- Users cannot tamper with has_ever_activated_business
      NEW.has_ever_activated_business := COALESCE(OLD.has_ever_activated_business, false);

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

DROP TRIGGER IF EXISTS tr_prevent_subscription_tampering ON public.subscriptions;
CREATE TRIGGER tr_prevent_subscription_tampering
  BEFORE INSERT OR UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.check_subscription_security();

-- ------------------------------------------------------------
-- 4B. Safe Normalization, Constraints & Current-Cycle Grandfathering Backfill
-- ------------------------------------------------------------
ALTER TABLE public.subscriptions DISABLE TRIGGER tr_prevent_subscription_tampering;

UPDATE public.subscriptions
SET plan_type = LOWER(TRIM(plan_type))
WHERE plan_type IS NOT NULL AND plan_type <> LOWER(TRIM(plan_type));

UPDATE public.subscriptions
SET plan_type = 'free'
WHERE plan_type IS NULL OR plan_type NOT IN ('free', 'pro', 'business');

-- Grandfather existing ACTIVE Pro subscribers ONLY through the end of their CURRENT paid cycle
UPDATE public.subscriptions
SET legacy_full_access_until = valid_until
WHERE plan_type = 'pro'
  AND LOWER(COALESCE(status, '')) IN ('ativo', 'active')
  AND valid_until IS NOT NULL
  AND valid_until > NOW()
  AND legacy_full_access_until IS NULL;

UPDATE public.subscriptions
SET has_ever_activated_business = true
WHERE plan_type = 'business'
  AND LOWER(COALESCE(status, '')) IN ('ativo', 'active');

ALTER TABLE public.subscriptions ENABLE TRIGGER tr_prevent_subscription_tampering;

ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS chk_subscriptions_plan_type;
ALTER TABLE public.subscriptions
  ADD CONSTRAINT chk_subscriptions_plan_type
  CHECK (plan_type IN ('free', 'pro', 'business'));

ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS chk_subscriptions_requested_plan_type;
ALTER TABLE public.subscriptions
  ADD CONSTRAINT chk_subscriptions_requested_plan_type
  CHECK (requested_plan_type IS NULL OR requested_plan_type IN ('pro', 'business'));

-- ------------------------------------------------------------
-- 5. Update `check_document_limits()` to Allow Pro & Business + 7-Day Trial
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_document_limits()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user_id UUID;
  v_company_created_at TIMESTAMPTZ;
  v_plan_type TEXT;
  v_sub_status TEXT;
  v_valid_until TIMESTAMPTZ;

  v_free_plan_docs_limit INT;
  v_trial_days INT;
  v_maintenance_mode BOOLEAN;

  v_days_since_reg INT;
  v_docs_this_month INT;
  v_start_of_month DATE;
  v_end_of_month DATE;
BEGIN
  IF public.is_current_request_admin() THEN
    RETURN NEW;
  END IF;

  SELECT user_id, created_at INTO v_user_id, v_company_created_at
  FROM public.companies WHERE id = NEW.company_id;

  SELECT free_plan_docs_limit, trial_days, maintenance_mode
  INTO v_free_plan_docs_limit, v_trial_days, v_maintenance_mode
  FROM public.system_settings
  WHERE id = '00000000-0000-0000-0000-000000000001';

  IF v_maintenance_mode THEN
    RAISE EXCEPTION 'O sistema encontra-se em manutenção.';
  END IF;

  SELECT LOWER(COALESCE(plan_type, 'free')), LOWER(COALESCE(status, '')), valid_until
  INTO v_plan_type, v_sub_status, v_valid_until
  FROM public.subscriptions WHERE user_id = v_user_id;

  -- Active paid Pro OR Business subscribers have unlimited documents
  IF v_plan_type IN ('pro', 'business')
     AND v_sub_status IN ('ativo', 'active')
     AND v_valid_until IS NOT NULL
     AND v_valid_until > NOW() THEN
    RETURN NEW;
  END IF;

  -- Free / Trial logic (default 7 days; respects 0 if configured explicitly by Admin)
  v_days_since_reg := FLOOR(EXTRACT(EPOCH FROM (NOW() - v_company_created_at)) / 86400);
  v_trial_days := COALESCE(v_trial_days, 7);

  IF v_days_since_reg > v_trial_days THEN
    RAISE EXCEPTION 'O seu período de teste gratuito de % dias expirou. Ative o Plano Pro ou Business.', v_trial_days;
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

-- ------------------------------------------------------------
-- 6. Server-Side Business Module Access Check (`hr` & `contracts_ai`)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.company_has_business_access(p_company_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
AS $$
DECLARE
  v_owner_id UUID;
  v_plan TEXT;
  v_status TEXT;
  v_valid_until TIMESTAMPTZ;
  v_legacy_until TIMESTAMPTZ;
BEGIN
  IF public.is_current_request_admin() THEN
    RETURN true;
  END IF;

  IF p_company_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT user_id INTO v_owner_id
  FROM public.companies
  WHERE id = p_company_id
  LIMIT 1;

  IF v_owner_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT
    LOWER(COALESCE(plan_type, 'free')),
    LOWER(COALESCE(status, '')),
    valid_until,
    legacy_full_access_until
  INTO v_plan, v_status, v_valid_until, v_legacy_until
  FROM public.subscriptions
  WHERE user_id = v_owner_id
  LIMIT 1;

  IF v_status IN ('ativo', 'active') AND v_valid_until IS NOT NULL AND v_valid_until > NOW() THEN
    IF v_plan = 'business' THEN
      RETURN true;
    END IF;
    -- Grandfathered Pro users keep Business features ONLY through their initial paid cycle
    IF v_plan = 'pro' AND v_legacy_until IS NOT NULL AND v_legacy_until >= NOW() THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$;

GRANT EXECUTE ON FUNCTION public.company_has_business_access(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.company_has_business_access(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.tr_fn_enforce_business_plan_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT public.company_has_business_access(NEW.company_id) THEN
    RAISE EXCEPTION 'Funcionalidade exclusiva do Plano Business (1500 MT/mês). Atualize a sua assinatura para utilizar este módulo.';
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.contracts') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS tr_enforce_business_contracts ON public.contracts';
    EXECUTE 'CREATE TRIGGER tr_enforce_business_contracts BEFORE INSERT ON public.contracts FOR EACH ROW EXECUTE FUNCTION public.tr_fn_enforce_business_plan_insert()';
  END IF;

  IF to_regclass('public.hr_employees') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS tr_enforce_business_hr_employees ON public.hr_employees';
    EXECUTE 'CREATE TRIGGER tr_enforce_business_hr_employees BEFORE INSERT ON public.hr_employees FOR EACH ROW EXECUTE FUNCTION public.tr_fn_enforce_business_plan_insert()';
  END IF;

  IF to_regclass('public.hr_profiles') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS tr_enforce_business_hr_profiles ON public.hr_profiles';
    EXECUTE 'CREATE TRIGGER tr_enforce_business_hr_profiles BEFORE INSERT ON public.hr_profiles FOR EACH ROW EXECUTE FUNCTION public.tr_fn_enforce_business_plan_insert()';
  END IF;
END $$;

-- ------------------------------------------------------------
-- 7. Admin Subscription Processing & Manual Plan Assignment RPCs
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_process_subscription_request(
  p_subscription_id UUID,
  p_decision TEXT,
  p_target_plan TEXT DEFAULT NULL,
  p_days INTEGER DEFAULT 30
)
RETURNS public.subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_sub public.subscriptions%ROWTYPE;
  v_decision TEXT := LOWER(TRIM(COALESCE(p_decision, '')));
  v_plan TEXT;
  v_days INT := GREATEST(1, COALESCE(p_days, 30));
  v_was_active BOOLEAN := false;
  v_base_until TIMESTAMPTZ;
BEGIN
  IF NOT public.is_current_request_admin() THEN
    RAISE EXCEPTION 'Acesso negado: apenas o Super Admin pode processar pedidos de subscrição.';
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE id = p_subscription_id
  FOR UPDATE;

  IF v_sub.id IS NULL THEN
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
      CASE WHEN LOWER(COALESCE(v_sub.plan_type, '')) IN ('pro', 'business') THEN LOWER(v_sub.plan_type) ELSE 'pro' END
    )));

    IF v_plan NOT IN ('pro', 'business') THEN
      v_plan := 'pro';
    END IF;

    -- Keep legacy_full_access_until UNCHANGED on Pro renewals (A3 rule: initial cycle only)
    -- and clear it once upgraded to Business (no longer legacy Pro)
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
        WHEN v_plan = 'business' THEN true
        ELSE COALESCE(v_sub.has_ever_activated_business, false)
      END,
      requested_plan_type = NULL,
      pending_receipt_url = NULL,
      pending_notes = NULL,
      pending_requested_at = NULL,
      legacy_full_access_until = CASE
        WHEN v_plan = 'business' THEN NULL
        ELSE v_sub.legacy_full_access_until
      END,
      updated_at = NOW()
    WHERE id = v_sub.id
    RETURNING * INTO v_sub;

    RETURN v_sub;
  ELSIF v_decision = 'reject' THEN
    -- If company is already actively on Pro and requested Business upgrade, keep their Pro active!
    -- If request was unactivated (Trial/Free trying Pro or Business), reset plan_type to 'free' so they are not locked on rejected tier.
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
AS $$
DECLARE
  v_plan TEXT := LOWER(TRIM(COALESCE(p_plan_type, 'free')));
  v_days INT := GREATEST(1, COALESCE(p_days, 30));
  v_sub public.subscriptions%ROWTYPE;
BEGIN
  IF NOT public.is_current_request_admin() THEN
    RAISE EXCEPTION 'Acesso negado: apenas o Super Admin pode ajustar planos manualmente.';
  END IF;

  IF v_plan NOT IN ('free', 'pro', 'business') THEN
    RAISE EXCEPTION 'Plano inválido: %', p_plan_type;
  END IF;

  INSERT INTO public.subscriptions (
    user_id,
    plan_type,
    status,
    valid_until,
    has_ever_activated_business,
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
    (v_plan = 'business'),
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
    has_ever_activated_business = (EXCLUDED.plan_type = 'business'),
    requested_plan_type = NULL,
    pending_receipt_url = NULL,
    pending_notes = NULL,
    pending_requested_at = NULL,
    legacy_full_access_until = CASE
      WHEN EXCLUDED.plan_type IN ('business', 'free') THEN NULL
      ELSE public.subscriptions.legacy_full_access_until
    END,
    updated_at = NOW()
  RETURNING * INTO v_sub;

  RETURN v_sub;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_process_subscription_request(UUID, TEXT, TEXT, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_company_plan(UUID, TEXT, INTEGER) TO authenticated;

-- ------------------------------------------------------------
-- 8. Update Push Notification Trigger (`0039`) for Pro + Business & Upgrades
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tr_fn_notify_subscription_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id UUID;
  v_comp_name TEXT;
  v_old_status TEXT := '';
  v_new_status TEXT := LOWER(COALESCE(NEW.status, ''));
  v_old_plan TEXT := '';
  v_new_plan TEXT := LOWER(COALESCE(NEW.plan_type, 'pro'));
  v_old_req TEXT := '';
  v_new_req TEXT := LOWER(COALESCE(NEW.requested_plan_type, ''));
  v_plan_label TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_old_status := LOWER(COALESCE(OLD.status, ''));
    v_old_plan := LOWER(COALESCE(OLD.plan_type, ''));
    v_old_req := LOWER(COALESCE(OLD.requested_plan_type, ''));
  END IF;

  SELECT name INTO v_comp_name
  FROM public.companies
  WHERE user_id = NEW.user_id
  LIMIT 1;

  -- Pending payment OR pending active upgrade request -> notify Admins
  IF (
    (TG_OP = 'INSERT' AND v_new_status IN ('pendente', 'pending'))
    OR (TG_OP = 'UPDATE' AND v_old_status IS DISTINCT FROM v_new_status AND v_new_status IN ('pendente', 'pending'))
    OR (
      TG_OP = 'UPDATE'
      AND v_new_req IN ('pro', 'business')
      AND (
        v_old_req IS DISTINCT FROM v_new_req
        OR NEW.pending_requested_at IS DISTINCT FROM OLD.pending_requested_at
      )
    )
  ) THEN
    v_plan_label := CASE WHEN COALESCE(NULLIF(v_new_req, ''), v_new_plan) = 'business' THEN 'Business' ELSE 'Pro' END;
    FOR v_admin_id IN SELECT public.get_admin_user_ids()
    LOOP
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
      VALUES (
        v_admin_id,
        'Pagamento de assinatura pendente',
        format(
          '%s enviou um comprovativo de pagamento para o Plano %s.',
          COALESCE(NULLIF(TRIM(v_comp_name), ''), 'Uma empresa'),
          v_plan_label
        ),
        'warning',
        '/admin/faturacao',
        'subscription_pending',
        true
      );
    END LOOP;
    RETURN NEW;
  END IF;

  -- Activation, upgrade to Business, or renewal extension -> notify Company
  IF TG_OP = 'UPDATE' AND (
    (v_old_status IS DISTINCT FROM v_new_status AND v_new_status IN ('ativo', 'active'))
    OR (v_new_status IN ('ativo', 'active') AND v_old_plan IS DISTINCT FROM v_new_plan AND v_new_plan IN ('pro', 'business'))
    OR (v_new_status IN ('ativo', 'active') AND v_old_req IN ('pro', 'business') AND v_new_req = '' AND NEW.valid_until IS DISTINCT FROM OLD.valid_until)
  ) THEN
    IF v_new_plan IN ('pro', 'business') THEN
      v_plan_label := CASE WHEN v_new_plan = 'business' THEN 'Business' ELSE 'Pro' END;
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
      VALUES (
        NEW.user_id,
        format('Plano %s ativado!', v_plan_label),
        CASE
          WHEN NEW.valid_until IS NOT NULL THEN
            format('O seu pagamento foi aprovado! O Plano %s está ativo até %s.', v_plan_label, to_char(NEW.valid_until AT TIME ZONE 'UTC', 'DD/MM/YYYY'))
          ELSE
            format('O seu pagamento foi aprovado e o Plano %s já se encontra ativo!', v_plan_label)
        END,
        'success',
        '/painel/assinatura',
        'subscription_approved',
        true
      );
    END IF;
  ELSIF TG_OP = 'UPDATE' AND (
    (v_old_status IS DISTINCT FROM v_new_status AND v_new_status IN ('rejected', 'rejeitado', 'cancelado', 'cancelled'))
    OR (NEW.last_rejection_at IS DISTINCT FROM OLD.last_rejection_at)
  ) THEN
    INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
    VALUES (
      NEW.user_id,
      'Atualização da sua assinatura',
      'O pedido de assinatura foi recusado ou cancelado. Aceda a Assinatura para verificar ou enviar novo comprovativo.',
      'warning',
      '/painel/assinatura',
      'subscription_rejected',
      true
    );
  END IF;

  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------
-- 9. Ensure Supabase Realtime Publication Includes Pricing & Subscriptions
-- ------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['system_settings', 'subscriptions']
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
    RAISE WARNING 'Realtime publication skip: %', SQLERRM;
END $$;

