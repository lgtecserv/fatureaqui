-- ============================================================
-- FatureAqui — Migration 0039: Real-Time & Push Notifications (VAPID + FCM v1)
-- ============================================================

-- Ensure extensions exist
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_net";

-- 1. Upgrade public.notifications with optional metadata / event_key / sound
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS event_key TEXT,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS sound BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created
  ON public.notifications (user_id, is_read, created_at DESC);

-- Allow admins to manage/read all notifications when needed and users to delete their own
DROP POLICY IF EXISTS "Users can delete their own notifications" ON public.notifications;
CREATE POLICY "Users can delete their own notifications" ON public.notifications
  FOR DELETE USING (auth.uid() = user_id);

-- 2. Create public.push_subscriptions table (supports Web Push VAPID + Firebase FCM Android/Web)
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id UUID REFERENCES public.companies(id) ON DELETE CASCADE,
  is_admin BOOLEAN NOT NULL DEFAULT false,
  platform TEXT NOT NULL CHECK (platform IN ('web', 'android', 'ios', 'desktop')),
  provider TEXT NOT NULL CHECK (provider IN ('webpush', 'fcm')),
  endpoint TEXT NOT NULL,
  p256dh TEXT,
  auth TEXT,
  fcm_token TEXT,
  device_label TEXT,
  user_agent TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, endpoint)
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_active
  ON public.push_subscriptions (user_id, is_active);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_admin_active
  ON public.push_subscriptions (is_admin, is_active);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users can manage own push subscriptions" ON public.push_subscriptions
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins can view all push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Admins can view all push subscriptions" ON public.push_subscriptions
  FOR SELECT
  USING (LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('lgtecserv@gmail.com', 'lgtecserv.com@gmail.com'));

-- 3. Enable Supabase Realtime publication cleanly for notifications and core live tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'notifications',
    'community_posts',
    'community_comments',
    'tickets',
    'ticket_messages',
    'subscriptions',
    'companies'
  ]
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
END $$;

-- 4. Helper: resolve Admin Auth User IDs dynamically
CREATE OR REPLACE FUNCTION public.get_admin_user_ids()
RETURNS SETOF UUID
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT id
  FROM auth.users
  WHERE LOWER(COALESCE(email, '')) IN ('lgtecserv@gmail.com', 'lgtecserv.com@gmail.com');
$$;

-- 5. Helper: check whether a user_id belongs to an Admin account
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

-- 6. Safe async dispatcher to Edge Function (single or batch push)
CREATE OR REPLACE FUNCTION public.dispatch_push_http(p_payload JSONB)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_internal_secret TEXT := 'fatureaqui_internal_secret_9f8b7c6d5e4f3a2b1';
BEGIN
  PERFORM net.http_post(
    url := 'https://sesbyfhonbigmtfyavck.supabase.co/functions/v1/send-push-notification',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Internal-Secret', v_internal_secret
    ),
    body := p_payload
  );
EXCEPTION
  WHEN OTHERS THEN
    -- Never abort database transactions if pg_net queue or HTTP dispatch encounters an error
    RAISE WARNING 'dispatch_push_http warning: %', SQLERRM;
END;
$$;

-- 7. Trigger on notifications AFTER INSERT -> fires push for single-recipient notifications
CREATE OR REPLACE FUNCTION public.tr_fn_notifications_dispatch_push()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF COALESCE((NEW.metadata ->> 'push_batch')::boolean, false) = true THEN
    RETURN NULL;
  END IF;

  PERFORM public.dispatch_push_http(
    jsonb_build_object(
      'action', 'single',
      'notification_id', NEW.id,
      'user_id', NEW.user_id,
      'title', NEW.title,
      'message', NEW.message,
      'type', NEW.type,
      'link', NEW.link,
      'event_key', COALESCE(NEW.event_key, 'general'),
      'sound', COALESCE(NEW.sound, true)
    )
  );

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_push_on_notification ON public.notifications;
CREATE TRIGGER tr_notify_push_on_notification
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notifications_dispatch_push();

-- 8. EVENT 1: New Company Registered -> Alert Admin
CREATE OR REPLACE FUNCTION public.tr_fn_notify_company_registered()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id UUID;
BEGIN
  IF LOWER(COALESCE(NEW.email, '')) IN ('lgtecserv@gmail.com', 'lgtecserv.com@gmail.com') THEN
    RETURN NEW;
  END IF;

  FOR v_admin_id IN SELECT public.get_admin_user_ids()
  LOOP
    INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
    VALUES (
      v_admin_id,
      'Nova empresa registada',
      format(
        '%s (%s) acabou de criar conta no FatureAqui.',
        COALESCE(NULLIF(TRIM(NEW.name), ''), 'Nova Empresa'),
        COALESCE(NULLIF(TRIM(NEW.email), ''), 'sem email')
      ),
      'info',
      '/admin/empresas',
      'company_registered',
      true
    );
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_company_registered ON public.companies;
CREATE TRIGGER tr_notify_company_registered
  AFTER INSERT ON public.companies
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_company_registered();

-- 9. EVENT 2: Subscription Paid/Pending -> Alert Admin | Approved/Rejected -> Alert Company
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
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_old_status := LOWER(COALESCE(OLD.status, ''));
  END IF;

  SELECT name INTO v_comp_name
  FROM public.companies
  WHERE user_id = NEW.user_id
  LIMIT 1;

  IF (TG_OP = 'INSERT' AND v_new_status IN ('pendente', 'pending'))
     OR (TG_OP = 'UPDATE' AND v_old_status IS DISTINCT FROM v_new_status AND v_new_status IN ('pendente', 'pending')) THEN
    FOR v_admin_id IN SELECT public.get_admin_user_ids()
    LOOP
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
      VALUES (
        v_admin_id,
        'Pagamento de assinatura pendente',
        format(
          '%s enviou um comprovativo de pagamento para o Plano %s.',
          COALESCE(NULLIF(TRIM(v_comp_name), ''), 'Uma empresa'),
          UPPER(COALESCE(NEW.plan_type, 'PRO'))
        ),
        'warning',
        '/admin/faturacao',
        'subscription_pending',
        true
      );
    END LOOP;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND v_old_status IS DISTINCT FROM v_new_status THEN
    IF v_new_status IN ('ativo', 'active') AND LOWER(COALESCE(NEW.plan_type, '')) = 'pro' THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
      VALUES (
        NEW.user_id,
        'Plano Pro ativado!',
        CASE
          WHEN NEW.valid_until IS NOT NULL THEN
            format('O seu pagamento foi aprovado! O Plano Pro está ativo até %s.', to_char(NEW.valid_until AT TIME ZONE 'UTC', 'DD/MM/YYYY'))
          ELSE
            'O seu pagamento foi aprovado e o Plano Pro já se encontra ativo!'
        END,
        'success',
        '/painel/assinatura',
        'subscription_approved',
        true
      );
    ELSIF v_new_status IN ('rejected', 'rejeitado', 'cancelado', 'cancelled') THEN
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
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_subscription_events ON public.subscriptions;
CREATE TRIGGER tr_notify_subscription_events
  AFTER INSERT OR UPDATE ON public.subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_subscription_events();

-- 10. EVENT 3: Support Tickets Created -> Alert Admin | Ticket Closed -> Alert Company
CREATE OR REPLACE FUNCTION public.tr_fn_notify_ticket_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_id UUID;
  v_comp_name TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT name INTO v_comp_name
    FROM public.companies
    WHERE user_id = NEW.user_id
    LIMIT 1;

    FOR v_admin_id IN SELECT public.get_admin_user_ids()
    LOOP
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
      VALUES (
        v_admin_id,
        'Novo ticket de suporte',
        format('%s abriu um ticket: "%s"', COALESCE(NULLIF(TRIM(v_comp_name), ''), 'Empresa'), LEFT(NEW.subject, 100)),
        'warning',
        '/admin/suporte',
        'ticket_created',
        true
      );
    END LOOP;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'fechado' THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
      VALUES (
        NEW.user_id,
        'Ticket de suporte resolvido',
        format('O seu ticket "%s" foi marcado como concluído pela equipa técnica.', LEFT(NEW.subject, 90)),
        'success',
        '/painel/suporte',
        'ticket_closed',
        true
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_ticket_events ON public.tickets;
CREATE TRIGGER tr_notify_ticket_events
  AFTER INSERT OR UPDATE ON public.tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_ticket_events();

-- 11. EVENT 4: Support Ticket Messages (Admin reply -> Company | Client follow-up -> Admin)
CREATE OR REPLACE FUNCTION public.tr_fn_notify_ticket_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_ticket_owner UUID;
  v_subject TEXT;
  v_msg_count INTEGER;
  v_is_sender_admin BOOLEAN;
  v_comp_name TEXT;
  v_admin_id UUID;
BEGIN
  SELECT user_id, subject INTO v_ticket_owner, v_subject
  FROM public.tickets
  WHERE id = NEW.ticket_id;

  IF v_ticket_owner IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO v_msg_count
  FROM public.ticket_messages
  WHERE ticket_id = NEW.ticket_id;

  v_is_sender_admin := public.is_admin_user(NEW.user_id);

  IF v_is_sender_admin AND NEW.user_id IS DISTINCT FROM v_ticket_owner THEN
    INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
    VALUES (
      v_ticket_owner,
      'Resposta da Equipa de Suporte',
      format('%s: %s', LEFT(COALESCE(v_subject, 'Ticket'), 45), LEFT(REGEXP_REPLACE(NEW.message, '\s+', ' ', 'g'), 100)),
      'info',
      '/painel/suporte',
      'ticket_reply',
      true
    );
  ELSIF NOT v_is_sender_admin AND v_msg_count > 1 THEN
    SELECT name INTO v_comp_name FROM public.companies WHERE user_id = NEW.user_id LIMIT 1;
    FOR v_admin_id IN SELECT public.get_admin_user_ids()
    LOOP
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
      VALUES (
        v_admin_id,
        'Nova resposta no suporte',
        format('%s respondeu em "%s": %s', COALESCE(NULLIF(TRIM(v_comp_name), ''), 'Empresa'), LEFT(COALESCE(v_subject, 'Ticket'), 40), LEFT(REGEXP_REPLACE(NEW.message, '\s+', ' ', 'g'), 80)),
        'info',
        '/admin/suporte',
        'ticket_client_reply',
        true
      );
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_ticket_message ON public.ticket_messages;
CREATE TRIGGER tr_notify_ticket_message
  AFTER INSERT ON public.ticket_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_ticket_message();

-- 12. EVENT 5: New Community Post -> Global Broadcast to ALL Companies + Admin (except author)
CREATE OR REPLACE FUNCTION public.tr_fn_notify_community_post()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_author_name TEXT;
  v_preview TEXT;
  v_title TEXT;
  v_message TEXT;
  v_target_user_ids UUID[];
  v_meta JSONB;
BEGIN
  IF NEW.company_id IS NULL THEN
    v_author_name := 'Equipa FatureAqui';
    v_title := 'Comunicado Oficial na Comunidade';
  ELSE
    SELECT name INTO v_author_name FROM public.companies WHERE id = NEW.company_id LIMIT 1;
    v_author_name := COALESCE(NULLIF(TRIM(v_author_name), ''), 'Empresa');
    v_title := 'Nova publicação na Comunidade';
  END IF;

  v_preview := LEFT(REGEXP_REPLACE(COALESCE(NEW.content, ''), '\s+', ' ', 'g'), 110);
  IF v_preview = '' THEN
    v_preview := 'Publicou novo conteúdo com imagem.';
  END IF;

  v_message := format('%s: %s', v_author_name, v_preview);
  v_meta := jsonb_build_object('push_batch', true, 'post_id', NEW.id);

  WITH recipients AS (
    SELECT DISTINCT u.id AS uid,
      public.is_admin_user(u.id) AS is_adm
    FROM auth.users u
    LEFT JOIN public.companies c ON c.user_id = u.id
    WHERE u.id IS DISTINCT FROM NEW.user_id
      AND (c.id IS NOT NULL OR public.is_admin_user(u.id))
  ),
  inserted AS (
    INSERT INTO public.notifications (user_id, title, message, type, link, event_key, metadata, sound)
    SELECT
      r.uid,
      v_title,
      v_message,
      'info',
      CASE WHEN r.is_adm THEN '/admin/comunidade' ELSE '/painel/comunidade' END,
      'community_post',
      v_meta,
      true
    FROM recipients r
    RETURNING user_id
  )
  SELECT array_agg(user_id) INTO v_target_user_ids FROM inserted;

  IF v_target_user_ids IS NOT NULL AND array_length(v_target_user_ids, 1) > 0 THEN
    PERFORM public.dispatch_push_http(
      jsonb_build_object(
        'action', 'broadcast',
        'user_ids', to_jsonb(v_target_user_ids),
        'title', v_title,
        'message', v_message,
        'type', 'info',
        'link', '/painel/comunidade',
        'admin_link', '/admin/comunidade',
        'event_key', 'community_post',
        'sound', true
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_community_post ON public.community_posts;
CREATE TRIGGER tr_notify_community_post
  AFTER INSERT ON public.community_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_community_post();

-- 13. EVENT 6: Community Comment / Reply -> Notify Post Author and Parent Comment Author
CREATE OR REPLACE FUNCTION public.tr_fn_notify_community_comment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_post_user UUID;
  v_parent_user UUID;
  v_commenter_name TEXT;
  v_preview TEXT;
BEGIN
  SELECT user_id INTO v_post_user FROM public.community_posts WHERE id = NEW.post_id;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT user_id INTO v_parent_user FROM public.community_comments WHERE id = NEW.parent_id;
  END IF;

  IF NEW.company_id IS NULL THEN
    v_commenter_name := 'Equipa FatureAqui';
  ELSE
    SELECT name INTO v_commenter_name FROM public.companies WHERE id = NEW.company_id LIMIT 1;
    v_commenter_name := COALESCE(NULLIF(TRIM(v_commenter_name), ''), 'Empresa');
  END IF;

  v_preview := LEFT(REGEXP_REPLACE(COALESCE(NEW.content, ''), '\s+', ' ', 'g'), 100);

  IF v_parent_user IS NOT NULL AND v_parent_user IS DISTINCT FROM NEW.user_id THEN
    INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
    VALUES (
      v_parent_user,
      'Nova resposta ao seu comentário',
      format('%s respondeu: "%s"', v_commenter_name, v_preview),
      'info',
      CASE WHEN public.is_admin_user(v_parent_user) THEN '/admin/comunidade' ELSE '/painel/comunidade' END,
      'community_reply',
      true
    );
  END IF;

  IF v_post_user IS NOT NULL
     AND v_post_user IS DISTINCT FROM NEW.user_id
     AND v_post_user IS DISTINCT FROM v_parent_user THEN
    INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
    VALUES (
      v_post_user,
      'Novo comentário na sua publicação',
      format('%s comentou: "%s"', v_commenter_name, v_preview),
      'info',
      CASE WHEN public.is_admin_user(v_post_user) THEN '/admin/comunidade' ELSE '/painel/comunidade' END,
      'community_comment',
      true
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_community_comment ON public.community_comments;
CREATE TRIGGER tr_notify_community_comment
  AFTER INSERT ON public.community_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_community_comment();

-- 14. EVENT 7: Community Like -> Notify Post Author
CREATE OR REPLACE FUNCTION public.tr_fn_notify_community_like()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_post_user UUID;
  v_liker_name TEXT;
BEGIN
  SELECT user_id INTO v_post_user FROM public.community_posts WHERE id = NEW.post_id;
  IF v_post_user IS NULL OR v_post_user = NEW.user_id THEN
    RETURN NEW;
  END IF;

  SELECT name INTO v_liker_name FROM public.companies WHERE user_id = NEW.user_id LIMIT 1;
  v_liker_name := COALESCE(NULLIF(TRIM(v_liker_name), ''), 'Uma empresa');

  INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
  VALUES (
    v_post_user,
    'Nova reação na Comunidade',
    format('%s gostou da sua publicação na rede empresarial.', v_liker_name),
    'info',
    CASE WHEN public.is_admin_user(v_post_user) THEN '/admin/comunidade' ELSE '/painel/comunidade' END,
    'community_like',
    true
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_community_like ON public.community_likes;
CREATE TRIGGER tr_notify_community_like
  AFTER INSERT ON public.community_likes
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_community_like();

-- 15. EVENT 8: Direct Community Chat Message -> Notify Recipient
CREATE OR REPLACE FUNCTION public.tr_fn_notify_community_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_p1 UUID;
  v_p2 UUID;
  v_recipient UUID;
  v_sender_name TEXT;
  v_preview TEXT;
BEGIN
  SELECT participant1_id, participant2_id INTO v_p1, v_p2
  FROM public.community_chats
  WHERE id = NEW.chat_id;

  IF v_p1 IS NULL THEN
    RETURN NEW;
  END IF;

  v_recipient := CASE WHEN v_p1 = NEW.sender_id THEN v_p2 ELSE v_p1 END;
  IF v_recipient IS NULL OR v_recipient = NEW.sender_id THEN
    RETURN NEW;
  END IF;

  IF public.is_admin_user(NEW.sender_id) THEN
    v_sender_name := 'Equipa FatureAqui';
  ELSE
    SELECT name INTO v_sender_name FROM public.companies WHERE user_id = NEW.sender_id LIMIT 1;
    v_sender_name := COALESCE(NULLIF(TRIM(v_sender_name), ''), 'Empresa');
  END IF;

  v_preview := LEFT(REGEXP_REPLACE(COALESCE(NEW.content, ''), '\s+', ' ', 'g'), 100);
  IF v_preview = '' THEN
    v_preview := 'Enviou uma imagem na conversa.';
  END IF;

  INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
  VALUES (
    v_recipient,
    format('Nova mensagem de %s', v_sender_name),
    v_preview,
    'info',
    '/painel/comunidade',
    'community_dm',
    true
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_community_message ON public.community_messages;
CREATE TRIGGER tr_notify_community_message
  AFTER INSERT ON public.community_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_community_message();

-- 16. EVENT 9: Fiscal Documents (Paid / Partial / Cancelled / Emitted) -> Notify Company
CREATE OR REPLACE FUNCTION public.tr_fn_notify_document_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_owner_id UUID;
  v_total_fmt TEXT;
BEGIN
  IF NEW.status = 'rascunho' THEN
    RETURN NEW;
  END IF;

  SELECT user_id INTO v_owner_id FROM public.companies WHERE id = NEW.company_id LIMIT 1;
  IF v_owner_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_total_fmt := TRIM(to_char(COALESCE(NEW.total, 0), 'FM999G999G990D00'));

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IS DISTINCT FROM NEW.status THEN
      IF NEW.status = 'pago' THEN
        INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
        VALUES (
          v_owner_id,
          format('Fatura liquidada: %s', NEW.number),
          format('O documento %s para %s (%s MT) foi totalmente liquidado.', NEW.number, COALESCE(NEW.client_name, 'Cliente'), v_total_fmt),
          'success',
          '/painel/facturacao',
          'invoice_paid',
          true
        );
        RETURN NEW;
      ELSIF NEW.status = 'parcial' THEN
        INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
        VALUES (
          v_owner_id,
          format('Pagamento parcial: %s', NEW.number),
          format('Registado pagamento parcial no documento %s (%s).', NEW.number, COALESCE(NEW.client_name, 'Cliente')),
          'info',
          '/painel/facturacao',
          'invoice_partial',
          true
        );
        RETURN NEW;
      ELSIF NEW.status = 'cancelado' THEN
        INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
        VALUES (
          v_owner_id,
          format('Documento anulado: %s', NEW.number),
          format('O documento %s (%s) foi anulado no sistema.', NEW.number, COALESCE(NEW.client_name, 'Cliente')),
          'warning',
          '/painel/facturacao',
          'document_cancelled',
          true
        );
        RETURN NEW;
      END IF;
    END IF;

    IF OLD.status = 'rascunho' AND NEW.status = 'emitido' THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
      VALUES (
        v_owner_id,
        format('Documento emitido: %s', NEW.number),
        format('Emitido com sucesso para %s no valor de %s MT.', COALESCE(NEW.client_name, 'Cliente'), v_total_fmt),
        'success',
        '/painel/facturacao',
        'document_emitted',
        true
      );
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' AND NEW.status = 'emitido' THEN
    INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
    VALUES (
      v_owner_id,
      format('Documento emitido: %s', NEW.number),
      format('Emitido com sucesso para %s no valor de %s MT.', COALESCE(NEW.client_name, 'Cliente'), v_total_fmt),
      'success',
      '/painel/facturacao',
      'document_emitted',
      true
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_document_events ON public.documents;
CREATE TRIGGER tr_notify_document_events
  AFTER INSERT OR UPDATE ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_document_events();

-- 17. EVENT 10: Contract Finalized -> Notify Company
CREATE OR REPLACE FUNCTION public.tr_fn_notify_contract_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_owner_id UUID;
BEGIN
  IF NEW.status <> 'finalizado' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'finalizado' THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT user_id INTO v_owner_id FROM public.companies WHERE id = NEW.company_id LIMIT 1;
  IF v_owner_id IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications (user_id, title, message, type, link, event_key, sound)
  VALUES (
    v_owner_id,
    'Contrato finalizado com sucesso',
    format('O contrato "%s" está pronto para download em PDF ou Word.', LEFT(NEW.title, 85)),
    'success',
    '/painel/contratos',
    'contract_finalized',
    true
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_contract_events ON public.contracts;
CREATE TRIGGER tr_notify_contract_events
  AFTER INSERT OR UPDATE ON public.contracts
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_contract_events();

-- 18. EVENT 11: Marketing Campaign / Global Communication -> Broadcast Push + Notification
CREATE OR REPLACE FUNCTION public.tr_fn_notify_marketing_campaign()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_title TEXT := format('Comunicado FatureAqui: %s', LEFT(NEW.subject, 80));
  v_message TEXT := 'A equipa FatureAqui enviou uma nova atualização importante para a sua empresa.';
  v_target_user_ids UUID[];
  v_meta JSONB := jsonb_build_object('push_batch', true, 'campaign_id', NEW.id);
BEGIN
  WITH recipients AS (
    SELECT DISTINCT c.user_id AS uid
    FROM public.companies c
    WHERE NOT public.is_admin_user(c.user_id)
  ),
  inserted AS (
    INSERT INTO public.notifications (user_id, title, message, type, link, event_key, metadata, sound)
    SELECT r.uid, v_title, v_message, 'info', '/painel', 'marketing_campaign', v_meta, true
    FROM recipients r
    RETURNING user_id
  )
  SELECT array_agg(user_id) INTO v_target_user_ids FROM inserted;

  IF v_target_user_ids IS NOT NULL AND array_length(v_target_user_ids, 1) > 0 THEN
    PERFORM public.dispatch_push_http(
      jsonb_build_object(
        'action', 'broadcast',
        'user_ids', to_jsonb(v_target_user_ids),
        'title', v_title,
        'message', v_message,
        'type', 'info',
        'link', '/painel',
        'event_key', 'marketing_campaign',
        'sound', true
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_marketing_campaign ON public.marketing_campaigns;
CREATE TRIGGER tr_notify_marketing_campaign
  AFTER INSERT ON public.marketing_campaigns
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_marketing_campaign();

-- 19. EVENT 12: System Maintenance Toggle -> Broadcast Alert
CREATE OR REPLACE FUNCTION public.tr_fn_notify_maintenance_toggle()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_title TEXT := 'Aviso de Manutenção do Sistema';
  v_message TEXT := 'O FatureAqui entrou temporariamente em modo de manutenção programada.';
  v_target_user_ids UUID[];
  v_meta JSONB := jsonb_build_object('push_batch', true, 'maintenance_mode', true);
BEGIN
  IF COALESCE(OLD.maintenance_mode, false) = false AND COALESCE(NEW.maintenance_mode, false) = true THEN
    WITH recipients AS (
      SELECT DISTINCT c.user_id AS uid
      FROM public.companies c
      WHERE NOT public.is_admin_user(c.user_id)
    ),
    inserted AS (
      INSERT INTO public.notifications (user_id, title, message, type, link, event_key, metadata, sound)
      SELECT r.uid, v_title, v_message, 'warning', '/painel', 'system_maintenance', v_meta, true
      FROM recipients r
      RETURNING user_id
    )
    SELECT array_agg(user_id) INTO v_target_user_ids FROM inserted;

    IF v_target_user_ids IS NOT NULL AND array_length(v_target_user_ids, 1) > 0 THEN
      PERFORM public.dispatch_push_http(
        jsonb_build_object(
          'action', 'broadcast',
          'user_ids', to_jsonb(v_target_user_ids),
          'title', v_title,
          'message', v_message,
          'type', 'warning',
          'link', '/painel',
          'event_key', 'system_maintenance',
          'sound', true
        )
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_notify_maintenance_toggle ON public.system_settings;
CREATE TRIGGER tr_notify_maintenance_toggle
  AFTER UPDATE ON public.system_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.tr_fn_notify_maintenance_toggle();
