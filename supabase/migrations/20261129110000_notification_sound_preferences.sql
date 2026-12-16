BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE public.notification_preferences ADD COLUMN sound_tone text NOT NULL DEFAULT 'premium'
  CHECK (sound_tone IN ('premium','classic','soft'));

-- Keep the response shape for installed clients built before the tone picker.
CREATE OR REPLACE FUNCTION public.phase8_snapshot() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('rows',COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (SELECT id,seq::text,business_unit_id,kind,severity,title,entity_type,entity_id,created_at,read_at FROM public.staff_notifications ORDER BY seq DESC LIMIT 50) s),'[]'::jsonb),
 'unread',(SELECT count(*) FROM public.staff_notifications WHERE read_at IS NULL),'through',COALESCE((SELECT max(seq)::text FROM public.staff_notifications),'0'),
 'preferences',COALESCE((SELECT to_jsonb(p)-'user_id'-'sound_tone' FROM public.notification_preferences p WHERE user_id=auth.uid()),'{}'::jsonb));
$$;

CREATE FUNCTION public.phase8_snapshot(_include_sound_tone boolean) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN _include_sound_tone THEN jsonb_set(public.phase8_snapshot(),'{preferences,sound_tone}',
   to_jsonb(COALESCE((SELECT p.sound_tone FROM public.notification_preferences p WHERE p.user_id=auth.uid()),'premium')))
 ELSE public.phase8_snapshot() END;
$$;
REVOKE ALL ON FUNCTION public.phase8_snapshot(boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phase8_snapshot(boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.phase8_user_action(_action text,_id uuid DEFAULT NULL,_through bigint DEFAULT NULL,_preferences jsonb DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_staff() THEN RAISE EXCEPTION 'staff access required'; END IF;
 IF _action='read' THEN
   UPDATE public.staff_notifications SET read_at=COALESCE(read_at,now()) WHERE id=_id AND recipient_id=auth.uid() AND public.phase8_can_read(business_unit_id,kind);
 ELSIF _action='read_all' THEN
   IF _through IS NULL OR _through<0 THEN RAISE EXCEPTION 'invalid read boundary'; END IF;
   UPDATE public.staff_notifications SET read_at=COALESCE(read_at,now()) WHERE recipient_id=auth.uid() AND seq<=_through AND public.phase8_can_read(business_unit_id,kind);
 ELSIF _action='preferences' THEN
   p:=_preferences;
   IF p IS NULL OR jsonb_typeof(p)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(p) k WHERE k<>ALL(ARRAY['in_app','sound','sound_tone','volume','normal','important','urgent','categories','email_urgent']))
   OR NOT(p ?& ARRAY['in_app','sound','volume','normal','important','urgent','categories','email_urgent'])
   OR EXISTS(SELECT 1 FROM jsonb_each(p) v WHERE v.key NOT IN ('volume','categories','sound_tone') AND jsonb_typeof(v.value)<>'boolean')
   OR jsonb_typeof(p->'volume')<>'number' OR NOT((p->>'volume')::numeric BETWEEN 0 AND 1)
   OR jsonb_typeof(p->'categories')<>'object'
   OR (p ? 'sound_tone' AND (jsonb_typeof(p->'sound_tone')<>'string' OR p->>'sound_tone' NOT IN ('premium','classic','soft')))
   THEN RAISE EXCEPTION 'invalid preferences'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_each(p->'categories') v WHERE v.key<>ALL(ARRAY['RIDE_ENQUIRY','CONTACT_MESSAGE','CHAT_MESSAGE','CHAT_HANDOFF','BOOKING_CREATED','BOOKING_CONFIRMED','BOOKING_CANCELLED','DEPOSIT_VERIFIED','PAYMENT_EXCEPTION','COMMUNICATION_FAILED']) OR jsonb_typeof(v.value)<>'boolean') THEN RAISE EXCEPTION 'invalid categories'; END IF;
   PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,8));
   IF NOT(p ? 'sound_tone') THEN
     p:=p || jsonb_build_object('sound_tone',COALESCE((SELECT x.sound_tone FROM public.notification_preferences x WHERE x.user_id=auth.uid()),'premium'));
   END IF;
   IF EXISTS(SELECT 1 FROM public.notification_preferences x WHERE x.user_id=auth.uid() AND (to_jsonb(x)-'user_id'-'updated_at')=p) THEN RETURN; END IF;
   INSERT INTO public.notification_preferences(user_id,in_app,sound,volume,normal,important,urgent,categories,email_urgent,sound_tone)
   VALUES(auth.uid(),(p->>'in_app')::boolean,(p->>'sound')::boolean,(p->>'volume')::numeric,(p->>'normal')::boolean,(p->>'important')::boolean,(p->>'urgent')::boolean,p->'categories',(p->>'email_urgent')::boolean,p->>'sound_tone')
   ON CONFLICT(user_id) DO UPDATE SET in_app=excluded.in_app,sound=excluded.sound,volume=excluded.volume,normal=excluded.normal,important=excluded.important,urgent=excluded.urgent,categories=excluded.categories,email_urgent=excluded.email_urgent,sound_tone=excluded.sound_tone,updated_at=clock_timestamp();
   INSERT INTO public.activities(business_unit_id,entity_type,entity_id,activity_type,actor_id,description,metadata)
   SELECT COALESCE(business_unit_id,(SELECT id FROM public.business_units ORDER BY id LIMIT 1)),'profile',auth.uid(),'NOTIFICATION_PREFERENCES_UPDATED',auth.uid(),'Own notification preferences updated',jsonb_build_object('authoritative',true) FROM public.user_roles WHERE user_id=auth.uid() ORDER BY business_unit_id NULLS LAST LIMIT 1;
 ELSE RAISE EXCEPTION 'invalid notification action'; END IF;
END;
$$;
COMMIT;
