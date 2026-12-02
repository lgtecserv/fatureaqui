-- ============================================================
-- FatureAqui — Migration: AI Contracts Module
-- ============================================================

CREATE TABLE IF NOT EXISTS public.contracts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  contract_type TEXT NOT NULL DEFAULT 'prestacao_servicos',
  status TEXT NOT NULL DEFAULT 'rascunho', -- 'rascunho' | 'finalizado'
  counterparty_name TEXT,
  counterparty_nuit TEXT,
  counterparty_email TEXT,
  counterparty_phone TEXT,
  counterparty_address TEXT,
  content_markdown TEXT NOT NULL DEFAULT '',
  ai_messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contracts_company_updated
  ON public.contracts (company_id, updated_at DESC);

ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage contracts for their company" ON public.contracts;
CREATE POLICY "Users can manage contracts for their company" ON public.contracts FOR ALL USING (
  EXISTS (SELECT 1 FROM public.companies WHERE id = contracts.company_id AND user_id = auth.uid())
);
