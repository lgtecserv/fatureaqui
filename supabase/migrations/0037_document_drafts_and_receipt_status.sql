-- ============================================================
-- FatureAqui — Migration: Drafts, Immutability & Receipt Status Sync
-- ============================================================

-- 1. PERFORMANCE INDEXES FOR 1,000+ DOCUMENTS SEARCH & REFERENCE LOOKUP
CREATE INDEX IF NOT EXISTS idx_documents_company_type_date
  ON public.documents (company_id, type, date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_company_reference_invoice
  ON public.documents (company_id, reference_invoice)
  WHERE reference_invoice IS NOT NULL;


-- 2. UPDATE DOCUMENT IMMUTABILITY TRIGGER
-- - Drafts ('rascunho') can be freely edited and finalized to 'emitido'.
-- - Emitted/partially-paid/paid documents ('emitido', 'parcial', 'pago') cannot have
--   financial values, client info, or numbering altered.
-- - Transition to 'cancelado' is allowed without altering financial/client fields.
-- - Transition between 'emitido', 'parcial', and 'pago' is allowed only via the
--   server-side receipt/note sync trigger (app.syncing_invoice_status = 'true').
-- - Canceled documents ('cancelado') are final and immutable.
CREATE OR REPLACE FUNCTION prevent_emitted_document_tampering()
RETURNS TRIGGER AS $$
DECLARE
  is_admin BOOLEAN := false;
  is_syncing_status BOOLEAN := false;
BEGIN
  IF auth.jwt() ->> 'email' IN ('lgtecserv@gmail.com', 'lgtecserv.com@gmail.com') THEN
    is_admin := true;
  END IF;

  IF current_setting('app.syncing_invoice_status', true) = 'true' THEN
    is_syncing_status := true;
  END IF;

  IF NOT is_admin THEN
    -- Drafts can be freely edited or promoted to emitido
    IF OLD.status = 'rascunho' THEN
      RETURN NEW;
    END IF;

    IF OLD.status IN ('emitido', 'parcial', 'pago') THEN
      -- Automatic status sync from linked RC / NC / ND trigger
      IF is_syncing_status AND NEW.status IN ('emitido', 'parcial', 'pago') THEN
        IF NEW.total IS DISTINCT FROM OLD.total
           OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
           OR NEW.client_name IS DISTINCT FROM OLD.client_name
           OR NEW.number IS DISTINCT FROM OLD.number
           OR NEW.type IS DISTINCT FROM OLD.type THEN
          RAISE EXCEPTION 'Conformidade: Não é permitido alterar valores ou cliente durante sincronização de estado.';
        END IF;
        RETURN NEW;
      END IF;

      -- Canceling an active emitted/partial/paid document
      IF NEW.status = 'cancelado' THEN
        IF NEW.total IS DISTINCT FROM OLD.total
           OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
           OR NEW.client_name IS DISTINCT FROM OLD.client_name
           OR NEW.number IS DISTINCT FROM OLD.number
           OR NEW.type IS DISTINCT FROM OLD.type THEN
          RAISE EXCEPTION 'Fraude Detetada: Não pode alterar os valores financeiros nem o cliente de uma fatura emitida. Apenas a pode cancelar.';
        END IF;
        RETURN NEW;
      END IF;

      RAISE EXCEPTION 'Conformidade: Documentos emitidos ou cancelados são finais e não podem ser alterados.';
    END IF;

    IF OLD.status = 'cancelado' THEN
      RAISE EXCEPTION 'Conformidade: Documentos emitidos ou cancelados são finais e não podem ser alterados.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS tr_prevent_emitted_document_tampering ON public.documents;
CREATE TRIGGER tr_prevent_emitted_document_tampering
BEFORE UPDATE ON public.documents
FOR EACH ROW EXECUTE FUNCTION prevent_emitted_document_tampering();


-- 3. PREVENT DELETION OF EMITTED / CANCELED DOCUMENTS (ONLY DRAFTS CAN BE DELETED)
CREATE OR REPLACE FUNCTION prevent_emitted_document_deletion()
RETURNS TRIGGER AS $$
DECLARE
  is_admin BOOLEAN := false;
BEGIN
  IF auth.jwt() ->> 'email' IN ('lgtecserv@gmail.com', 'lgtecserv.com@gmail.com') THEN
    is_admin := true;
  END IF;

  IF NOT is_admin AND OLD.status <> 'rascunho' THEN
    RAISE EXCEPTION 'Conformidade: Documentos emitidos não podem ser apagados. Utilize a opção Anular (Cancelar) ou emita uma Nota de Crédito.';
  END IF;

  RETURN OLD;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS tr_prevent_emitted_document_deletion ON public.documents;
CREATE TRIGGER tr_prevent_emitted_document_deletion
BEFORE DELETE ON public.documents
FOR EACH ROW EXECUTE FUNCTION prevent_emitted_document_deletion();


-- 4. PROTECT DOCUMENT ITEMS OF FINALIZED DOCUMENTS
CREATE OR REPLACE FUNCTION prevent_emitted_document_items_tampering()
RETURNS TRIGGER AS $$
DECLARE
  is_admin BOOLEAN := false;
  v_doc_id UUID;
  v_doc_status TEXT;
  v_doc_created_at TIMESTAMPTZ;
BEGIN
  IF auth.jwt() ->> 'email' IN ('lgtecserv@gmail.com', 'lgtecserv.com@gmail.com') THEN
    is_admin := true;
  END IF;

  IF is_admin THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_doc_id := COALESCE(NEW.document_id, OLD.document_id);

  SELECT status, created_at
  INTO v_doc_status, v_doc_created_at
  FROM public.documents
  WHERE id = v_doc_id;

  -- If parent document does not exist (e.g., cascade delete after authorized parent deletion), allow
  IF NOT FOUND THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF v_doc_status = 'rascunho' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Allow initial two-step insert immediately after creating an emitted document
  IF TG_OP = 'INSERT' AND v_doc_created_at >= (NOW() - interval '30 seconds') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Conformidade: Não é permitido alterar os artigos de um documento já emitido ou cancelado.';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS tr_prevent_emitted_document_items_tampering ON public.document_items;
CREATE TRIGGER tr_prevent_emitted_document_items_tampering
BEFORE INSERT OR UPDATE OR DELETE ON public.document_items
FOR EACH ROW EXECUTE FUNCTION prevent_emitted_document_items_tampering();


-- 5. AUTOMATIC INVOICE (FT) PAYMENT STATUS SYNC WHEN RC / NC / ND CHANGES
CREATE OR REPLACE FUNCTION recalculate_referenced_invoice_status(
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
    RETURN;
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN type = 'RC' THEN total ELSE 0 END), 0),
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
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION trigger_sync_referenced_invoice_status()
RETURNS TRIGGER AS $$
BEGIN
  -- Avoid recursive re-entry when updating the FT row
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.type IN ('RC', 'NC', 'ND') AND OLD.reference_invoice IS NOT NULL THEN
    PERFORM recalculate_referenced_invoice_status(OLD.company_id, OLD.reference_invoice);
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.type IN ('RC', 'NC', 'ND') AND NEW.reference_invoice IS NOT NULL THEN
    PERFORM recalculate_referenced_invoice_status(NEW.company_id, NEW.reference_invoice);
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS tr_sync_referenced_invoice_status ON public.documents;
CREATE TRIGGER tr_sync_referenced_invoice_status
AFTER INSERT OR UPDATE OR DELETE ON public.documents
FOR EACH ROW EXECUTE FUNCTION trigger_sync_referenced_invoice_status();
