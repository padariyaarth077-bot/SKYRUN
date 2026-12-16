BEGIN;

ALTER TABLE public.communication_outbox DROP CONSTRAINT communication_outbox_entity_type_check;
ALTER TABLE public.communication_outbox ADD CONSTRAINT communication_outbox_entity_type_check
  CHECK (entity_type IN ('lead','ride_request','quote','booking','conversation'));
ALTER TABLE public.communication_outbox DROP CONSTRAINT communication_outbox_kind_check;
ALTER TABLE public.communication_outbox ADD CONSTRAINT communication_outbox_kind_check
  CHECK (kind IN ('REGULAR_BOOKING_CONFIRMED','BOOKING_CONFIRMED','BOOKING_CANCELLED','STAFF_URGENT',
    'SPECIAL_TEAM','SPECIAL_ACK','REGULAR_ACK','REGULAR_STATUS','QUOTE_ACCEPTED_TEAM','RIDE_COMPLETE'));

CREATE TABLE public.communication_automation_rules (
  kind text PRIMARY KEY CHECK (kind IN ('SPECIAL_TEAM','SPECIAL_ACK','REGULAR_ACK','REGULAR_STATUS',
    'QUOTE_ACCEPTED_TEAM','RIDE_COMPLETE')),
  enabled boolean NOT NULL DEFAULT false,
  staff_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  CHECK (NOT enabled OR kind NOT IN ('SPECIAL_TEAM','QUOTE_ACCEPTED_TEAM') OR staff_id IS NOT NULL),
  CHECK (staff_id IS NULL OR kind IN ('SPECIAL_TEAM','QUOTE_ACCEPTED_TEAM'))
);
INSERT INTO public.communication_automation_rules(kind) VALUES
  ('SPECIAL_TEAM'),('SPECIAL_ACK'),('REGULAR_ACK'),('REGULAR_STATUS'),('QUOTE_ACCEPTED_TEAM'),('RIDE_COMPLETE');
ALTER TABLE public.communication_automation_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.communication_automation_rules FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.communication_automation_rules TO authenticated;
CREATE POLICY automation_owner ON public.communication_automation_rules FOR SELECT TO authenticated
  USING (public.is_super_admin());

CREATE FUNCTION public.crm_email_rule(_kind text,_enabled boolean,_staff uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'owner access required'; END IF;
  IF _staff IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM auth.users u JOIN public.user_roles r ON r.user_id=u.id
    WHERE u.id=_staff AND u.email_confirmed_at IS NOT NULL
    AND r.role::text IN ('SUPER_ADMIN','ADMIN','MANAGER')
  ) THEN RAISE EXCEPTION 'verified management recipient required'; END IF;
  UPDATE public.communication_automation_rules SET enabled=_enabled,staff_id=_staff WHERE kind=_kind;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown email rule'; END IF;
END $$;

CREATE FUNCTION public.crm_email_hold(_kind text,_unit uuid,_entity text,_id uuid,_customer uuid,_payload jsonb,_key text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rule public.communication_automation_rules%ROWTYPE; recipient_email text; target_key text;
BEGIN
  SELECT * INTO rule FROM public.communication_automation_rules WHERE kind=_kind AND enabled;
  IF NOT FOUND THEN RETURN; END IF;
  IF rule.staff_id IS NOT NULL THEN
    IF NOT public.phase8_audience(rule.staff_id,_unit,'BOOKING_CREATED') THEN RETURN; END IF;
    SELECT lower(email) INTO recipient_email FROM auth.users
      WHERE id=rule.staff_id AND email_confirmed_at IS NOT NULL;
    target_key := 'staff/' || rule.staff_id;
  ELSE
    SELECT lower(email) INTO recipient_email FROM public.customers WHERE id=_customer AND business_unit_id=_unit;
    target_key := 'customer/' || _customer;
  END IF;
  IF recipient_email IS NULL OR recipient_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  OR EXISTS (SELECT 1 FROM public.communication_events WHERE lower(recipient)=recipient_email
    AND kind IN ('email.bounced','email.complained','email.suppressed')) THEN RETURN; END IF;
  INSERT INTO public.communication_outbox(
    business_unit_id,source_key,recipient_key,kind,entity_type,entity_id,customer_id,staff_id,recipient,payload,state,failure_category)
  VALUES(_unit,'crm/' || _kind || '/' || _key,target_key,_kind,_entity,_id,
    CASE WHEN rule.staff_id IS NULL THEN _customer END,rule.staff_id,recipient_email,_payload,'HELD','AUTOMATION_NOT_RELEASED')
  ON CONFLICT(source_key,recipient_key) DO NOTHING;
END $$;

CREATE FUNCTION public.crm_email_capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.customers%ROWTYPE; req public.ride_requests%ROWTYPE; b public.bookings%ROWTYPE;
  vars jsonb; kind text;
BEGIN
  IF TG_TABLE_NAME='leads' THEN
    IF NEW.source <> 'RIDE_ENQUIRY' THEN RETURN NULL; END IF;
    IF TG_OP='INSERT' THEN
      PERFORM public.crm_email_hold('SPECIAL_TEAM',NEW.business_unit_id,'lead',NEW.id,NULL,
        jsonb_build_object('reference',NEW.lead_number),NEW.id::text);
    ELSIF NEW.status='GENUINE' AND OLD.status IS DISTINCT FROM NEW.status THEN
      SELECT * INTO c FROM public.customers WHERE id=NEW.customer_id AND business_unit_id=NEW.business_unit_id;
      PERFORM public.crm_email_hold('SPECIAL_ACK',NEW.business_unit_id,'lead',NEW.id,NEW.customer_id,
        jsonb_build_object('reference',NEW.lead_number,'name',c.full_name),NEW.id::text);
    END IF;
  ELSIF TG_TABLE_NAME='regular_ride_approvals' THEN
    IF TG_OP='UPDATE' AND NEW.state IS NOT DISTINCT FROM OLD.state THEN RETURN NULL; END IF;
    SELECT * INTO req FROM public.ride_requests WHERE id=NEW.ride_request_id;
    SELECT * INTO c FROM public.customers WHERE id=req.customer_id;
    vars := jsonb_build_object('reference',req.request_number,'name',c.full_name,'travelDate',req.travel_date,
      'pickupTime',req.pickup_time,'pickup',req.pickup_location,'dropoff',req.dropoff_location,
      'vehicle',NEW.category_code,'status',NEW.state);
    kind := CASE WHEN TG_OP='INSERT' THEN 'REGULAR_ACK' ELSE 'REGULAR_STATUS' END;
    PERFORM public.crm_email_hold(kind,req.business_unit_id,'ride_request',req.id,c.id,vars,req.id || '/' || NEW.state);
  ELSIF TG_TABLE_NAME='activities' THEN
    SELECT * INTO b FROM public.bookings WHERE id=NEW.entity_id AND business_unit_id=NEW.business_unit_id AND status='PENDING';
    IF FOUND AND EXISTS (
      SELECT 1 FROM public.quote_acceptance_links l JOIN public.quotes q ON q.id=l.quote_id
      WHERE l.id::text=NEW.metadata->>'link_id' AND l.booking_id=b.id AND l.accepted_at IS NOT NULL
        AND q.status='ACCEPTED' AND q.business_unit_id=b.business_unit_id
    ) THEN
      PERFORM public.crm_email_hold('QUOTE_ACCEPTED_TEAM',b.business_unit_id,'booking',b.id,NULL,
        jsonb_build_object('reference',b.booking_number),b.id::text);
    END IF;
  ELSIF TG_TABLE_NAME='bookings' THEN
    IF NEW.status='COMPLETED' AND OLD.status IS DISTINCT FROM NEW.status THEN
      SELECT * INTO c FROM public.customers WHERE id=NEW.customer_id;
      PERFORM public.crm_email_hold('RIDE_COMPLETE',NEW.business_unit_id,'booking',NEW.id,c.id,
        jsonb_build_object('reference',NEW.booking_number,'name',c.full_name,'travelDate',NEW.travel_date),NEW.id::text);
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER crm_email_lead AFTER INSERT OR UPDATE OF status ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.crm_email_capture();
CREATE TRIGGER crm_email_regular AFTER INSERT OR UPDATE OF state ON public.regular_ride_approvals
  FOR EACH ROW EXECUTE FUNCTION public.crm_email_capture();
CREATE TRIGGER crm_email_acceptance AFTER INSERT ON public.activities
  FOR EACH ROW WHEN (NEW.entity_type='booking' AND NEW.activity_type='CREATED')
  EXECUTE FUNCTION public.crm_email_capture();
CREATE TRIGGER crm_email_completed AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW WHEN (NEW.status='COMPLETED') EXECUTE FUNCTION public.crm_email_capture();

CREATE FUNCTION public.crm_held_resend(_id uuid,_operation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE original public.communication_outbox%ROWTYPE; inserted uuid;
BEGIN
  SELECT * INTO original FROM public.communication_outbox WHERE id=_id;
  IF NOT FOUND OR NOT public.can_manage_booking(original.business_unit_id) OR _operation IS NULL
    OR original.state NOT IN ('PROVIDER_ACCEPTED','DELIVERED') OR original.recipient IS NULL
    OR EXISTS (SELECT FROM public.communication_events WHERE lower(recipient)=lower(original.recipient)
      AND kind IN ('email.bounced','email.complained','email.suppressed'))
  THEN RAISE EXCEPTION 'resend unavailable'; END IF;
  INSERT INTO public.communication_outbox(business_unit_id,source_key,recipient_key,kind,entity_type,entity_id,
    customer_id,staff_id,recipient,payload,subject,message_text,message_html,state,failure_category)
  VALUES(original.business_unit_id,'manual-resend/' || _id || '/' || _operation,original.recipient_key,original.kind,
    original.entity_type,original.entity_id,original.customer_id,original.staff_id,original.recipient,original.payload,
    original.subject,original.message_text,original.message_html,'HELD','MANUAL_DELIVERY_NOT_RELEASED')
  ON CONFLICT(source_key,recipient_key) DO NOTHING RETURNING id INTO inserted;
  IF inserted IS NOT NULL THEN
    INSERT INTO public.activities(business_unit_id,entity_type,entity_id,activity_type,actor_id,description,metadata)
    VALUES(original.business_unit_id,original.entity_type,original.entity_id,'COMMUNICATION_RESEND_HELD',auth.uid(),
      'Staff prepared a held email resend',jsonb_build_object('communication_id',inserted,'original_id',_id));
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.crm_email_rule(text,boolean,uuid),public.crm_email_hold(text,uuid,text,uuid,uuid,jsonb,text),
  public.crm_email_capture(),public.crm_held_resend(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_email_rule(text,boolean,uuid),public.crm_held_resend(uuid,uuid) TO authenticated;
COMMIT;
