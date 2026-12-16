BEGIN;
SET LOCAL lock_timeout = '5s';

-- Use the same durable delivery path already used by new ride requests. The
-- booking and its notification event still commit or roll back together.
ALTER FUNCTION public.phase8_emit(uuid,text,text,text,text,text,uuid,uuid)
  RENAME TO phase8_emit_legacy;

CREATE FUNCTION public.phase8_emit(
  _unit uuid, _key text, _kind text, _severity text, _title text,
  _entity text, _id uuid, _actor uuid DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF _entity = 'booking' AND _kind IN ('BOOKING_CREATED','BOOKING_CONFIRMED') THEN
    WITH candidates AS MATERIALIZED (
      SELECT DISTINCT ur.user_id FROM public.user_roles ur
      WHERE (ur.business_unit_id = _unit OR ur.role = 'SUPER_ADMIN')
        AND ur.user_id IS DISTINCT FROM _actor
    )
    INSERT INTO public.intake_notification_queue(
      source_key,business_unit_id,kind,severity,title,entity_type,entity_id,recipient_ids
    )
    SELECT _key,_unit,_kind,_severity,_title,_entity,_id,array_agg(c.user_id ORDER BY c.user_id)
    FROM candidates c JOIN public.profiles p ON p.id = c.user_id AND p.status = 'ACTIVE'
    JOIN auth.users u ON u.id = c.user_id AND (u.banned_until IS NULL OR u.banned_until <= now())
    WHERE public.phase8_audience(c.user_id,_unit,_kind)
    HAVING count(*) > 0
    ON CONFLICT (source_key) DO NOTHING;
    RETURN;
  END IF;

  PERFORM public.phase8_emit_legacy(_unit,_key,_kind,_severity,_title,_entity,_id,_actor);
END;
$$;

REVOKE ALL ON FUNCTION public.phase8_emit(uuid,text,text,text,text,text,uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
