BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE public.staff_notifications DROP CONSTRAINT staff_notifications_entity_type_check;
ALTER TABLE public.staff_notifications ADD CONSTRAINT staff_notifications_entity_type_check
  CHECK(entity_type IN ('lead','booking','conversation','ride_request','quote','customer','communication')) NOT VALID;

CREATE OR REPLACE FUNCTION public.phase10f_open_notice(_user uuid,_session uuid,_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('entity_type',n.entity_type,'entity_id',n.entity_id,'kind',n.kind)
  FROM public.staff_notifications n WHERE n.id=_id AND n.recipient_id=_user
    AND public.phase10f_active(_user,_session) AND public.phase8_audience(_user,n.business_unit_id,n.kind)
    AND CASE n.entity_type
      WHEN 'lead' THEN EXISTS(SELECT 1 FROM public.leads e WHERE e.id=n.entity_id AND e.business_unit_id=n.business_unit_id)
      WHEN 'booking' THEN EXISTS(SELECT 1 FROM public.bookings e WHERE e.id=n.entity_id AND e.business_unit_id=n.business_unit_id)
      WHEN 'conversation' THEN EXISTS(SELECT 1 FROM public.conversations e WHERE e.id=n.entity_id AND e.business_unit_id=n.business_unit_id)
      WHEN 'ride_request' THEN EXISTS(SELECT 1 FROM public.ride_requests e WHERE e.id=n.entity_id AND e.business_unit_id=n.business_unit_id)
      WHEN 'quote' THEN EXISTS(SELECT 1 FROM public.quotes e WHERE e.id=n.entity_id AND e.business_unit_id=n.business_unit_id)
      WHEN 'customer' THEN EXISTS(SELECT 1 FROM public.customers e WHERE e.id=n.entity_id AND e.business_unit_id=n.business_unit_id)
      WHEN 'communication' THEN n.kind='COMMUNICATION_FAILED' AND EXISTS(SELECT 1 FROM public.communication_outbox e WHERE e.id=n.entity_id AND e.business_unit_id=n.business_unit_id)
      ELSE false END;
$$;
COMMIT;
