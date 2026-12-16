BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.admin_push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  endpoint text NOT NULL UNIQUE CHECK (length(endpoint) BETWEEN 20 AND 2048),
  p256dh text NOT NULL CHECK (length(p256dh)=87),
  auth_secret text NOT NULL CHECK (length(auth_secret)=22),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE INDEX admin_push_device_owner ON public.admin_push_devices(user_id) WHERE revoked_at IS NULL;

CREATE TABLE public.admin_push_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid REFERENCES public.staff_notifications(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES public.admin_push_devices(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','ACCEPTED','FAILED','CANCELED')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease uuid,
  provider_status integer,
  finished_at timestamptz,
  UNIQUE(notification_id,device_id)
);
CREATE INDEX admin_push_delivery_due ON public.admin_push_deliveries(next_attempt_at,id) WHERE state='PENDING';
CREATE INDEX admin_push_test_device ON public.admin_push_deliveries(device_id,created_at DESC) WHERE notification_id IS NULL;
ALTER TABLE public.admin_push_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_push_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_push_devices,public.admin_push_deliveries FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.phase10f_active(_user uuid,_session uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id JOIN public.profiles p ON p.id=u.id
    WHERE s.id=_session AND s.user_id=_user AND (s.not_after IS NULL OR s.not_after>now())
      AND (u.banned_until IS NULL OR u.banned_until<=now()) AND p.status='ACTIVE' AND public.is_staff(_user));
$$;

CREATE FUNCTION public.phase10f_device(_user uuid,_session uuid,_operation text,_device uuid DEFAULT NULL,
  _endpoint text DEFAULT NULL,_p256dh text DEFAULT NULL,_auth text DEFAULT NULL,_label text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE device public.admin_push_devices%ROWTYPE;
BEGIN
  IF NOT public.phase10f_active(_user,_session) THEN RAISE EXCEPTION 'Staff session required' USING ERRCODE='42501'; END IF;
  IF _operation='list' THEN
    RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'label',label,'createdAt',created_at,'currentSession',session_id=_session) ORDER BY created_at DESC)
      FROM public.admin_push_devices WHERE user_id=_user AND revoked_at IS NULL AND public.phase10f_active(user_id,session_id)),'[]'::jsonb);
  END IF;
  PERFORM 1 FROM auth.users WHERE id=_user FOR UPDATE;
  IF _operation='register' THEN
    UPDATE public.admin_push_devices SET revoked_at=now() WHERE user_id=_user AND revoked_at IS NULL
      AND (NOT public.phase10f_active(user_id,session_id) OR (session_id=_session AND endpoint<>_endpoint));
    IF (SELECT count(*) FROM public.admin_push_devices WHERE user_id=_user AND revoked_at IS NULL AND endpoint<>_endpoint)>=10
      THEN RAISE EXCEPTION 'Device limit reached'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.admin_push_devices WHERE user_id=_user AND endpoint=_endpoint)
      AND (SELECT count(*) FROM public.admin_push_devices WHERE user_id=_user AND created_at>now()-interval '1 hour')>=20
      THEN RAISE EXCEPTION 'Device enrollment limit reached' USING ERRCODE='54000'; END IF;
    INSERT INTO public.admin_push_devices(user_id,session_id,endpoint,p256dh,auth_secret,label)
    VALUES(_user,_session,_endpoint,_p256dh,_auth,_label)
    ON CONFLICT(endpoint) DO UPDATE SET session_id=EXCLUDED.session_id,p256dh=EXCLUDED.p256dh,
      auth_secret=EXCLUDED.auth_secret,label=EXCLUDED.label,revoked_at=NULL
    WHERE public.admin_push_devices.user_id=_user
    RETURNING * INTO device;
    IF device.id IS NULL THEN RAISE EXCEPTION 'Reset this subscription before switching accounts' USING ERRCODE='42501'; END IF;
    RETURN jsonb_build_object('id',device.id);
  ELSIF _operation IN ('revoke','logout') THEN
    UPDATE public.admin_push_devices SET revoked_at=now() WHERE user_id=_user AND revoked_at IS NULL
      AND ((_operation='revoke' AND id=_device) OR (_operation='logout' AND session_id=_session));
    RETURN '{}'::jsonb;
  ELSIF _operation='test' THEN
    SELECT * INTO device FROM public.admin_push_devices WHERE id=_device AND user_id=_user AND session_id=_session AND revoked_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'This device is unavailable' USING ERRCODE='42501'; END IF;
    IF EXISTS(SELECT 1 FROM public.admin_push_deliveries WHERE notification_id IS NULL AND device_id=_device AND created_at>now()-interval '1 minute')
      THEN RAISE EXCEPTION 'Wait before testing again' USING ERRCODE='54000'; END IF;
    INSERT INTO public.admin_push_deliveries(device_id,session_id) VALUES(device.id,_session);
    RETURN '{}'::jsonb;
  END IF;
  RAISE EXCEPTION 'Invalid device action';
END;
$$;

CREATE FUNCTION public.phase10f_queue_push() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  INSERT INTO public.admin_push_deliveries(notification_id,device_id,session_id)
  SELECT n.id,d.id,d.session_id FROM affected n JOIN public.admin_push_devices d ON d.user_id=n.recipient_id AND d.revoked_at IS NULL
  LEFT JOIN public.notification_preferences p ON p.user_id=n.recipient_id
  WHERE n.read_at IS NULL AND COALESCE(p.in_app,true) AND COALESCE(p.categories->>n.kind,'true')='true'
    AND public.phase10f_active(d.user_id,d.session_id)
  ON CONFLICT(notification_id,device_id) DO NOTHING;
  RETURN NULL;
END;
$$;
CREATE TRIGGER phase10f_queue_push AFTER INSERT ON public.staff_notifications
  REFERENCING NEW TABLE AS affected FOR EACH STATEMENT EXECUTE FUNCTION public.phase10f_queue_push();

CREATE FUNCTION public.phase10f_push_allowed(_delivery uuid,_lease uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.admin_push_deliveries q JOIN public.admin_push_devices d ON d.id=q.device_id
    LEFT JOIN public.staff_notifications n ON n.id=q.notification_id
    LEFT JOIN public.notification_preferences p ON p.user_id=d.user_id
    WHERE q.id=_delivery AND q.lease=_lease AND q.state='PENDING' AND q.created_at>now()-interval '15 minutes'
      AND d.revoked_at IS NULL AND d.session_id=q.session_id AND public.phase10f_active(d.user_id,d.session_id)
      AND (q.notification_id IS NULL OR (n.recipient_id=d.user_id AND n.read_at IS NULL
        AND COALESCE(p.in_app,true) AND COALESCE(p.categories->>n.kind,'true')='true'
        AND public.phase8_audience(d.user_id,n.business_unit_id,n.kind))));
$$;

CREATE FUNCTION public.phase10f_claim_push(_lease uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job public.admin_push_deliveries%ROWTYPE;
DECLARE device public.admin_push_devices%ROWTYPE;
DECLARE kind text;
DECLARE unread integer;
BEGIN
  SELECT * INTO job FROM public.admin_push_deliveries WHERE state='PENDING' AND next_attempt_at<=statement_timestamp()
    ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF job.attempts>=3 THEN
    UPDATE public.admin_push_deliveries SET state='FAILED',finished_at=now(),lease=NULL WHERE id=job.id;
    RETURN '{}'::jsonb;
  END IF;
  UPDATE public.admin_push_deliveries SET attempts=attempts+1,lease=_lease,next_attempt_at=now()+interval '30 seconds' WHERE id=job.id;
  IF NOT public.phase10f_push_allowed(job.id,_lease) THEN
    UPDATE public.admin_push_deliveries SET state='CANCELED',finished_at=now(),lease=NULL WHERE id=job.id;
    RETURN '{}'::jsonb;
  END IF;
  SELECT * INTO device FROM public.admin_push_devices WHERE id=job.device_id;
  SELECT n.kind INTO kind FROM public.staff_notifications n WHERE n.id=job.notification_id;
  SELECT count(*) INTO unread FROM public.staff_notifications n WHERE n.recipient_id=device.user_id AND n.read_at IS NULL
    AND public.phase8_audience(device.user_id,n.business_unit_id,n.kind);
  RETURN jsonb_build_object('id',job.id,'notice',job.notification_id,'kind',COALESCE(kind,'TEST'),'unread',unread,
    'endpoint',device.endpoint,'p256dh',device.p256dh,'auth',device.auth_secret);
END;
$$;

CREATE FUNCTION public.phase10f_finish_push(_delivery uuid,_lease uuid,_status integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job public.admin_push_deliveries%ROWTYPE;
DECLARE outcome text;
BEGIN
  SELECT * INTO job FROM public.admin_push_deliveries WHERE id=_delivery AND lease=_lease AND state='PENDING' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  outcome:=CASE WHEN _status BETWEEN 200 AND 299 THEN 'ACCEPTED' WHEN _status=-1 THEN 'CANCELED'
    WHEN job.attempts<3 AND (_status IN (0,408,429) OR _status BETWEEN 500 AND 599) THEN 'PENDING' ELSE 'FAILED' END;
  UPDATE public.admin_push_deliveries SET state=outcome,provider_status=NULLIF(_status,0),lease=NULL,
    finished_at=CASE WHEN outcome='PENDING' THEN NULL ELSE clock_timestamp() END,
    next_attempt_at=now()+make_interval(secs=>15*job.attempts) WHERE id=job.id;
  IF _status IN (404,410) THEN UPDATE public.admin_push_devices SET revoked_at=now() WHERE id=job.device_id AND session_id=job.session_id; END IF;
  RETURN true;
END;
$$;

CREATE FUNCTION public.phase10f_open_notice(_user uuid,_session uuid,_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('entity_type',entity_type,'entity_id',entity_id,'kind',kind)
  FROM public.staff_notifications WHERE id=_id AND recipient_id=_user
    AND public.phase10f_active(_user,_session) AND public.phase8_audience(_user,business_unit_id,kind);
$$;

REVOKE ALL ON FUNCTION public.phase10f_active(uuid,uuid),public.phase10f_queue_push(),
  public.phase10f_device(uuid,uuid,text,uuid,text,text,text,text),public.phase10f_push_allowed(uuid,uuid),
  public.phase10f_claim_push(uuid),public.phase10f_finish_push(uuid,uuid,integer),public.phase10f_open_notice(uuid,uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phase10f_device(uuid,uuid,text,uuid,text,text,text,text),public.phase10f_push_allowed(uuid,uuid),
  public.phase10f_claim_push(uuid),public.phase10f_finish_push(uuid,uuid,integer),public.phase10f_open_notice(uuid,uuid,uuid) TO service_role;
COMMIT;
