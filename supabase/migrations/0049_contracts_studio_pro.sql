-- ============================================================
-- FatureAqui — Migration 0049:
-- Contracts Studio Pro:
-- 1) Additive optional columns on public.contracts (100% backward compatible)
-- 2) Contract version history table (public.contract_versions)
-- 3) Company custom contract templates (public.contract_templates)
-- ============================================================

-- 1. Extend public.contracts safely without touching existing rows or constraints
ALTER TABLE public.contracts
  ADD COLUMN IF NOT EXISTS content_html TEXT,
  ADD COLUMN IF NOT EXISTS structured_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS styling_config JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2. Contract Version History (for version snapshots & recovery)
CREATE TABLE IF NOT EXISTS public.contract_versions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  label TEXT,
  title TEXT NOT NULL,
  content_markdown TEXT NOT NULL DEFAULT '',
  content_html TEXT,
  structured_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  styling_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  word_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contract_versions_contract_created
  ON public.contract_versions (contract_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_contract_versions_company
  ON public.contract_versions (company_id, created_at DESC);

ALTER TABLE public.contract_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage contract versions for their company" ON public.contract_versions;
CREATE POLICY "Users can manage contract versions for their company" ON public.contract_versions
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.id = contract_versions.company_id
        AND c.user_id = auth.uid()
    )
    OR public.is_admin_user(auth.uid())
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.id = contract_versions.company_id
        AND c.user_id = auth.uid()
    )
    OR public.is_admin_user(auth.uid())
  );

-- 3. Company Custom Contract Templates
CREATE TABLE IF NOT EXISTS public.contract_templates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  contract_type TEXT NOT NULL DEFAULT 'personalizado',
  description TEXT,
  content_markdown TEXT NOT NULL DEFAULT '',
  content_html TEXT,
  styling_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contract_templates_company_updated
  ON public.contract_templates (company_id, updated_at DESC);

ALTER TABLE public.contract_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage custom contract templates for their company" ON public.contract_templates;
CREATE POLICY "Users can manage custom contract templates for their company" ON public.contract_templates
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.id = contract_templates.company_id
        AND c.user_id = auth.uid()
    )
    OR public.is_admin_user(auth.uid())
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.id = contract_templates.company_id
        AND c.user_id = auth.uid()
    )
    OR public.is_admin_user(auth.uid())
  );
