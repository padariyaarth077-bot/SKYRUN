BEGIN;

CREATE TABLE public.crm_refresh_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_unit_id uuid,
  recipient_id uuid,
  area text NOT NULL CHECK (area IN ('leads','rides','approvals','quotes','bookings','customers','chat','activity','notifications','access','communications')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((business_unit_id IS NULL) <> (recipient_id IS NULL))
);
CREATE INDEX crm_refresh_signals_age ON public.crm_refresh_signals (created_at);
ALTER TABLE public.crm_refresh_signals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_refresh_signals FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.crm_refresh_signals TO authenticated;
CREATE POLICY crm_refresh_scope ON public.crm_refresh_signals FOR SELECT TO authenticated USING (
  recipient_id = auth.uid()
  OR (
    recipient_id IS NULL AND
    CASE WHEN area IN ('approvals','communications') THEN public.can_manage_booking(business_unit_id)
    ELSE public.is_staff() AND (
      public.is_super_admin() OR business_unit_id = ANY(public.current_user_business_unit_ids())
    ) END
  )
);
ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_refresh_signals;

CREATE FUNCTION public.crm_emit_refresh() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  next_row jsonb;
  prior_row jsonb;
  scope_column text := TG_ARGV[1];
  scoped_id uuid;
  prior_id uuid;
BEGIN
  IF TG_OP <> 'DELETE' THEN next_row := to_jsonb(NEW); END IF;
  IF TG_OP <> 'INSERT' THEN prior_row := to_jsonb(OLD); END IF;
  IF next_row IS NOT DISTINCT FROM prior_row THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME = 'conversation_messages' THEN
    SELECT business_unit_id INTO scoped_id FROM public.conversations
      WHERE id=(next_row->>'conversation_id')::uuid;
    SELECT business_unit_id INTO prior_id FROM public.conversations
      WHERE id=(prior_row->>'conversation_id')::uuid;
  ELSE
    scoped_id := (next_row->>scope_column)::uuid;
    prior_id := (prior_row->>scope_column)::uuid;
  END IF;
  INSERT INTO public.crm_refresh_signals(business_unit_id,recipient_id,area)
  SELECT CASE WHEN scope_column='business_unit_id' THEN id END,
         CASE WHEN scope_column<>'business_unit_id' THEN id END, TG_ARGV[0]
  FROM (SELECT DISTINCT id FROM unnest(ARRAY[scoped_id,prior_id]) t(id) WHERE id IS NOT NULL) scopes;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.crm_emit_refresh() FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE spec record;
BEGIN
  FOR spec IN SELECT * FROM (VALUES
    ('leads','leads','business_unit_id'), ('ride_requests','rides','business_unit_id'),
    ('regular_ride_approvals','approvals','business_unit_id'), ('quotes','quotes','business_unit_id'),
    ('bookings','bookings','business_unit_id'), ('customers','customers','business_unit_id'),
    ('conversations','chat','business_unit_id'), ('conversation_messages','chat','business_unit_id'),
    ('activities','activity','business_unit_id'), ('communication_outbox','communications','business_unit_id'),
    ('notification_preferences','notifications','user_id'),
    ('user_roles','access','user_id')
  ) AS targets(relation, area, scope) LOOP
    EXECUTE format(
      'CREATE TRIGGER crm_refresh AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.crm_emit_refresh(%L,%L)',
      spec.relation,spec.area,spec.scope
    );
  END LOOP;
END $$;

CREATE FUNCTION public.crm_emit_notification_refresh() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    INSERT INTO public.crm_refresh_signals(recipient_id,area)
    SELECT DISTINCT a.recipient_id,'notifications'
    FROM affected a JOIN previous p USING (id)
    WHERE a.read_at IS DISTINCT FROM p.read_at;
  ELSE
    INSERT INTO public.crm_refresh_signals(recipient_id,area)
    SELECT DISTINCT recipient_id,'notifications' FROM affected;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.crm_emit_notification_refresh() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER crm_notification_insert AFTER INSERT ON public.staff_notifications
  REFERENCING NEW TABLE AS affected FOR EACH STATEMENT EXECUTE FUNCTION public.crm_emit_notification_refresh();
CREATE TRIGGER crm_notification_update AFTER UPDATE ON public.staff_notifications
  REFERENCING OLD TABLE AS previous NEW TABLE AS affected FOR EACH STATEMENT EXECUTE FUNCTION public.crm_emit_notification_refresh();
CREATE TRIGGER crm_notification_delete AFTER DELETE ON public.staff_notifications
  REFERENCING OLD TABLE AS affected FOR EACH STATEMENT EXECUTE FUNCTION public.crm_emit_notification_refresh();

CREATE FUNCTION public.crm_chat_lead_alert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.phase8_emit(NEW.business_unit_id,'chat-contact/' || NEW.id,
    'CONTACT_MESSAGE','NORMAL','New website chat enquiry','lead',NEW.id);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.crm_chat_lead_alert() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER crm_chat_lead_alert AFTER INSERT ON public.leads FOR EACH ROW
WHEN (NEW.source = 'CHATBOT') EXECUTE FUNCTION public.crm_chat_lead_alert();

-- Leave the existing preference and magic boundary validation in the Phase 8 RPC.
CREATE FUNCTION public.phase10d_notification_unread(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_staff() THEN RAISE EXCEPTION 'staff access required'; END IF;
  UPDATE public.staff_notifications SET read_at=NULL
  WHERE id=_id AND recipient_id=auth.uid() AND read_at IS NOT NULL AND public.phase8_can_read(business_unit_id,kind);
END $$;
REVOKE ALL ON FUNCTION public.phase10d_notification_unread(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.phase10d_notification_unread(uuid) TO authenticated;

COMMIT;
