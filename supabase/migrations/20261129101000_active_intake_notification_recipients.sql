BEGIN;
SET LOCAL lock_timeout='5s';

CREATE OR REPLACE FUNCTION public.phase8_emit(
  _unit uuid,_key text,_kind text,_severity text,_title text,_entity text,_id uuid,_actor uuid DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (_kind = 'CONTACT_MESSAGE' AND _entity = 'lead'
        AND _key IN ('lead/' || _id, 'chat-contact/' || _id))
    OR (_kind = 'RIDE_ENQUIRY' AND (
        (_entity = 'lead' AND _key = 'lead/' || _id)
        OR (_entity = 'ride_request' AND _key = 'regular/request/' || _id))) THEN
    WITH candidates AS MATERIALIZED (
      SELECT DISTINCT ur.user_id FROM public.user_roles ur
      WHERE (ur.business_unit_id=_unit OR ur.role='SUPER_ADMIN') AND ur.user_id IS DISTINCT FROM _actor
    )
    INSERT INTO public.intake_notification_queue(
      source_key,business_unit_id,kind,severity,title,entity_type,entity_id,recipient_ids
    )
    SELECT _key,_unit,_kind,_severity,_title,_entity,_id,array_agg(c.user_id ORDER BY c.user_id)
    FROM candidates c JOIN public.profiles p ON p.id=c.user_id AND p.status='ACTIVE'
    JOIN auth.users u ON u.id=c.user_id AND (u.banned_until IS NULL OR u.banned_until<=now())
    WHERE public.phase8_audience(c.user_id,_unit,_kind)
    HAVING count(*)>0
    ON CONFLICT(source_key) DO NOTHING;
    RETURN;
  END IF;

  INSERT INTO public.staff_notifications(recipient_id,business_unit_id,source_key,kind,severity,title,entity_type,entity_id)
  SELECT DISTINCT ur.user_id,_unit,_key,_kind,_severity,_title,_entity,_id FROM public.user_roles ur
  WHERE (ur.business_unit_id=_unit OR ur.role='SUPER_ADMIN') AND public.phase8_audience(ur.user_id,_unit,_kind) AND ur.user_id IS DISTINCT FROM _actor
  ON CONFLICT(recipient_id,source_key) DO NOTHING;
  IF _kind IN ('CHAT_HANDOFF','PAYMENT_EXCEPTION') THEN
    INSERT INTO public.communication_outbox(business_unit_id,source_key,recipient_key,kind,entity_type,entity_id,staff_id,recipient,payload)
    SELECT DISTINCT _unit,_key,'staff/'||n.recipient_id,'STAFF_URGENT',_entity,_id,n.recipient_id,lower(u.email),jsonb_build_object('title',_title,'reference',_id,'eventKind',_kind)
    FROM public.staff_notifications n JOIN public.notification_preferences p ON p.user_id=n.recipient_id AND p.email_urgent
    JOIN auth.users u ON u.id=n.recipient_id AND u.email_confirmed_at IS NOT NULL
    WHERE n.source_key=_key AND n.business_unit_id=_unit AND u.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    ON CONFLICT(source_key,recipient_key) DO NOTHING;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.drain_intake_notification() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pending public.intake_notification_queue%ROWTYPE;
DECLARE claimed_at timestamptz;
DECLARE inserted integer;
BEGIN
  SELECT * INTO pending FROM public.intake_notification_queue
  WHERE next_attempt_at<=statement_timestamp()
  ORDER BY next_attempt_at,source_key LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN false; END IF;
  claimed_at:=clock_timestamp();

  BEGIN
    INSERT INTO public.staff_notifications(
      recipient_id,business_unit_id,source_key,kind,severity,title,entity_type,entity_id,created_at
    )
    SELECT recipient.id,pending.business_unit_id,pending.source_key,pending.kind,pending.severity,
      pending.title,pending.entity_type,pending.entity_id,pending.created_at
    FROM unnest(pending.recipient_ids) AS recipient(id)
    JOIN auth.users AS existing_user ON existing_user.id=recipient.id AND (existing_user.banned_until IS NULL OR existing_user.banned_until<=now())
    JOIN public.profiles p ON p.id=recipient.id AND p.status='ACTIVE'
    ORDER BY recipient.id
    ON CONFLICT(recipient_id,source_key) DO NOTHING;
    GET DIAGNOSTICS inserted = ROW_COUNT;
    DELETE FROM public.intake_notification_queue WHERE source_key=pending.source_key;
    IF current_setting('skyrun.intake_metrics',true)='on' THEN
      RAISE LOG 'skyrun_intake_fanout recipients=% enqueue_to_claim_ms=% claim_to_persist_ms=%', inserted,
        round(extract(epoch FROM claimed_at-pending.created_at)*1000,2),
        round(extract(epoch FROM clock_timestamp()-claimed_at)*1000,2);
    END IF;
    RETURN true;
  EXCEPTION WHEN query_canceled OR OTHERS THEN
    UPDATE public.intake_notification_queue SET failures=failures+1,
      next_attempt_at=clock_timestamp()+make_interval(secs=>least(60,2^least(failures+1,6)))
    WHERE source_key=pending.source_key;
    RAISE WARNING 'Intake notification retained for retry (SQLSTATE %)', SQLSTATE;
    RETURN false;
  END;
END;
$$;
COMMIT;
