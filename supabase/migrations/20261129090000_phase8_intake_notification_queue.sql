BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.intake_notification_queue (
  source_key text PRIMARY KEY,
  business_unit_id uuid NOT NULL REFERENCES public.business_units(id) ON DELETE RESTRICT,
  kind text NOT NULL,
  severity text NOT NULL,
  title text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  recipient_ids uuid[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  failures integer NOT NULL DEFAULT 0
);
CREATE INDEX intake_notification_queue_due ON public.intake_notification_queue(next_attempt_at, source_key);
ALTER TABLE public.intake_notification_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.intake_notification_queue FROM PUBLIC, anon, authenticated, service_role;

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
    INSERT INTO public.intake_notification_queue(
      source_key,business_unit_id,kind,severity,title,entity_type,entity_id,recipient_ids
    )
    SELECT _key,_unit,_kind,_severity,_title,_entity,_id,array_agg(eligible.user_id ORDER BY eligible.user_id)
    FROM (
      SELECT DISTINCT ur.user_id
      FROM public.user_roles ur
      WHERE (ur.business_unit_id=_unit OR ur.role='SUPER_ADMIN')
        AND public.phase8_audience(ur.user_id,_unit,_kind)
        AND ur.user_id IS DISTINCT FROM _actor
    ) eligible
    HAVING count(*) > 0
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

CREATE FUNCTION public.drain_intake_notification() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pending public.intake_notification_queue%ROWTYPE;
BEGIN
  SELECT * INTO pending FROM public.intake_notification_queue
  WHERE next_attempt_at <= clock_timestamp()
  ORDER BY next_attempt_at,source_key
  LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN false; END IF;

  BEGIN
    INSERT INTO public.staff_notifications(
      recipient_id,business_unit_id,source_key,kind,severity,title,entity_type,entity_id,created_at
    )
    SELECT recipient.id,pending.business_unit_id,pending.source_key,pending.kind,pending.severity,
      pending.title,pending.entity_type,pending.entity_id,pending.created_at
    FROM unnest(pending.recipient_ids) AS recipient(id)
    JOIN auth.users AS existing_user ON existing_user.id=recipient.id
    ORDER BY recipient.id
    ON CONFLICT(recipient_id,source_key) DO NOTHING;
    DELETE FROM public.intake_notification_queue WHERE source_key=pending.source_key;
    RETURN true;
  EXCEPTION WHEN query_canceled OR OTHERS THEN
    UPDATE public.intake_notification_queue
    SET failures=failures+1,
      next_attempt_at=clock_timestamp()+make_interval(secs => least(60,2^least(failures+1,6)))
    WHERE source_key=pending.source_key;
    RAISE WARNING 'Intake notification retained for retry (SQLSTATE %)', SQLSTATE;
    RETURN false;
  END;
END;
$$;
REVOKE ALL ON FUNCTION public.phase8_emit(uuid,text,text,text,text,text,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.drain_intake_notification() FROM PUBLIC,anon,authenticated,service_role;

CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule(
  'skyrun-intake-notifications',
  '1 second',
  'SET statement_timeout = ''45s''; SELECT public.drain_intake_notification();'
);
SELECT cron.schedule(
  'skyrun-intake-notification-job-retention',
  '30 3 * * *',
  $job$DELETE FROM cron.job_run_details
    WHERE jobid=(SELECT jobid FROM cron.job WHERE jobname='skyrun-intake-notifications' AND username=current_user)
      AND start_time < now()-interval '1 day'$job$
);
COMMIT;
