BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE public.intake_notification_queue ADD COLUMN priority_delivered boolean NOT NULL DEFAULT false;
CREATE INDEX intake_notification_lane_due ON public.intake_notification_queue(priority_delivered,next_attempt_at,source_key);

CREATE FUNCTION public.phase10f2_drain_intake(_lane text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pending public.intake_notification_queue%ROWTYPE;
DECLARE eligible uuid[];
DECLARE claimed_at timestamptz;
DECLARE selected_at timestamptz;
DECLARE inserted integer;
BEGIN
  IF _lane IS NULL OR _lane NOT IN ('priority','bulk','all') THEN RAISE EXCEPTION 'Invalid intake notification lane'; END IF;
  SELECT * INTO pending FROM public.intake_notification_queue
  WHERE next_attempt_at<=statement_timestamp()
    AND (_lane='all' OR priority_delivered=(_lane='bulk'))
  ORDER BY next_attempt_at,source_key LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN false; END IF;
  claimed_at:=clock_timestamp();

  BEGIN
    -- Earlier delivery for recent sessions and enrolled devices. Every other candidate remains on the same durable event.
    WITH candidates AS MATERIALIZED (
      SELECT recipient.id FROM unnest(pending.recipient_ids) AS recipient(id)
      WHERE _lane<>'priority'
        OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id=recipient.id
          AND COALESCE(s.updated_at,s.created_at)>=statement_timestamp()-interval '15 minutes'
          AND (s.not_after IS NULL OR s.not_after>statement_timestamp()))
        OR EXISTS (SELECT 1 FROM public.admin_push_devices d WHERE d.user_id=recipient.id
          AND d.revoked_at IS NULL AND public.phase10f_active(d.user_id,d.session_id))
    )
    SELECT COALESCE(array_agg(c.id ORDER BY c.id),'{}'::uuid[]) INTO eligible
    FROM candidates c JOIN auth.users u ON u.id=c.id AND (u.banned_until IS NULL OR u.banned_until<=now())
    JOIN public.profiles p ON p.id=c.id AND p.status='ACTIVE'
    WHERE public.phase8_audience(c.id,pending.business_unit_id,pending.kind);
    selected_at:=clock_timestamp();
    INSERT INTO public.staff_notifications(recipient_id,business_unit_id,source_key,kind,severity,title,entity_type,entity_id,created_at)
    SELECT recipient.id,pending.business_unit_id,pending.source_key,pending.kind,pending.severity,
      pending.title,pending.entity_type,pending.entity_id,pending.created_at
    FROM unnest(eligible) AS recipient(id)
    ON CONFLICT(recipient_id,source_key) DO NOTHING;
    GET DIAGNOSTICS inserted = ROW_COUNT;

    IF current_setting('skyrun.intake_metrics',true)='on' THEN
      RAISE LOG 'skyrun_intake_fanout lane=% recipients=% enqueue_to_claim_ms=% claim_to_select_ms=% select_to_insert_and_triggers_ms=%', _lane,inserted,
        round(extract(epoch FROM claimed_at-pending.created_at)*1000,2),
        round(extract(epoch FROM selected_at-claimed_at)*1000,2),
        round(extract(epoch FROM clock_timestamp()-selected_at)*1000,2);
    END IF;
    IF _lane='priority' AND cardinality(eligible)<cardinality(pending.recipient_ids) THEN
      UPDATE public.intake_notification_queue SET priority_delivered=true,failures=0,next_attempt_at=clock_timestamp(),
        recipient_ids=ARRAY(SELECT id FROM unnest(pending.recipient_ids) AS remainder(id) WHERE NOT id=ANY(eligible))
      WHERE source_key=pending.source_key;
    ELSE
      DELETE FROM public.intake_notification_queue WHERE source_key=pending.source_key;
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
REVOKE ALL ON FUNCTION public.phase10f2_drain_intake(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.drain_intake_notification() RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ SELECT public.phase10f2_drain_intake('all'); $$;

SELECT cron.schedule('skyrun-intake-notifications','1 second',
  'SET statement_timeout = ''45s''; SELECT public.phase10f2_drain_intake(''priority'');');
SELECT cron.schedule('skyrun-intake-notifications-bulk','1 second',
  'SET statement_timeout = ''45s''; SELECT public.phase10f2_drain_intake(''bulk'');');
SELECT cron.schedule('skyrun-intake-notification-job-retention','30 3 * * *',
  $job$DELETE FROM cron.job_run_details
    WHERE jobid IN (SELECT jobid FROM cron.job WHERE jobname IN ('skyrun-intake-notifications','skyrun-intake-notifications-bulk') AND username=current_user)
      AND start_time < now()-interval '1 day'$job$);
COMMIT;
