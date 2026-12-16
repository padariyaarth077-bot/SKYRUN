BEGIN;

ALTER TABLE public.ride_requests
  ADD COLUMN first_ride_offer_eligible boolean,
  DROP CONSTRAINT ride_request_offer_pair,
  ADD CONSTRAINT ride_request_offer_pair CHECK (
    (intake_source IS NULL AND coupon_code IS NULL AND first_ride_offer_eligible IS NULL)
    OR (intake_source IS NOT NULL AND intake_source = 'connect-qr' AND coupon_code IS NOT NULL AND (
      (coupon_code = 'DEMO10' AND first_ride_offer_eligible IS NULL)
      OR (coupon_code = 'SKYRUNFIRST10' AND first_ride_offer_eligible IS NOT NULL)
    ))
  );
ALTER TABLE public.regular_ride_approvals ADD COLUMN offer_base_amount numeric(10,2);
ALTER TABLE public.quotes ADD COLUMN offer_base_amount numeric(10,2);

CREATE FUNCTION public.first_ride_phone(_phone text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT CASE WHEN length(digits) = 10 THEN '1' || digits ELSE nullif(digits, '') END
  FROM (SELECT regexp_replace(regexp_replace(lower(_phone), '(ext[.]?|x|#).*$', ''), '[^0-9]', '', 'g') AS digits) parsed;
$$;
CREATE INDEX first_ride_customer_phone ON public.customers(business_unit_id, public.first_ride_phone(phone)) WHERE phone IS NOT NULL;
CREATE INDEX first_ride_customer_email ON public.customers(business_unit_id, lower(btrim(email))) WHERE email IS NOT NULL;
CREATE INDEX first_ride_active_claim ON public.ride_requests(business_unit_id, customer_id) WHERE first_ride_offer_eligible;

CREATE FUNCTION public.lock_first_ride_contact(_unit uuid, _email text, _phone text) RETURNS void
LANGUAGE sql SET search_path = '' AS $$
  SELECT pg_advisory_xact_lock(key) FROM (
    SELECT DISTINCT hashtextextended('first-ride/' || _unit::text || '/' || identity, 0) AS key
    FROM unnest(ARRAY['email/' || nullif(lower(btrim(_email)), ''), 'phone/' || public.first_ride_phone(_phone)]) identity
    WHERE identity IS NOT NULL
    ORDER BY key
  ) keys;
$$;

CREATE FUNCTION public.first_ride_available(_unit uuid, _email text, _phone text, _request uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path = '' AS $$
  WITH matched AS MATERIALIZED (
    SELECT id FROM public.customers
    WHERE business_unit_id = _unit AND (
      (email IS NOT NULL AND lower(btrim(email)) = nullif(lower(btrim(_email)), ''))
      OR (phone IS NOT NULL AND public.first_ride_phone(phone) = public.first_ride_phone(_phone))
    )
  )
  SELECT NOT EXISTS (
    SELECT 1 FROM public.bookings b JOIN matched m ON m.id = b.customer_id
    WHERE b.business_unit_id = _unit AND b.status <> 'CANCELLED'
      AND (_request IS NULL OR b.ride_request_id IS DISTINCT FROM _request)
  ) AND NOT EXISTS (
    SELECT 1 FROM public.ride_requests r JOIN matched m ON m.id = r.customer_id
    LEFT JOIN public.leads l ON l.id = r.lead_id
    WHERE r.business_unit_id = _unit AND r.id IS DISTINCT FROM _request AND r.first_ride_offer_eligible
      AND r.status IN ('SUBMITTED','UNDER_REVIEW','QUOTE_PENDING','QUOTED','ACCEPTED')
      AND (l.id IS NULL OR l.status NOT IN ('SPAM','LOST'))
      AND (r.travel_date >= (now() AT TIME ZONE 'America/Chicago')::date
           OR EXISTS (SELECT 1 FROM public.quotes q WHERE q.ride_request_id = r.id AND q.status IN ('DRAFT','SENT') AND q.valid_until > now()))
  );
$$;

CREATE FUNCTION public.submit_first_ride_offer(_ride jsonb, _subject text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  unit constant uuid := '00000000-0000-0000-0000-000000000002';
  key uuid := (_ride->>'submissionKey')::uuid;
  email text := _ride->>'email';
  phone text := _ride->>'phone';
  reply jsonb;
  existing public.ride_requests%ROWTYPE;
  eligible boolean;
BEGIN
  IF key IS NULL OR nullif(btrim(email),'') IS NULL OR public.first_ride_phone(phone) IS NULL
    THEN RAISE EXCEPTION 'booking contact required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(key::text)::bigint);
  SELECT * INTO existing FROM public.ride_requests WHERE business_unit_id = unit AND submission_key = key;
  IF FOUND THEN
    IF existing.coupon_code IS DISTINCT FROM 'SKYRUNFIRST10' THEN RAISE EXCEPTION 'submission source conflict'; END IF;
  ELSE
    PERFORM public.lock_first_ride_contact(unit, email, phone);
    eligible := public.first_ride_available(unit, email, phone);
  END IF;

  IF _ride->>'categoryCode' IS NOT NULL THEN
    reply := public.submit_regular_ride(
      key, _ride->>'categoryCode', _ride->>'name', email, phone, _ride->>'service',
      _ride->>'pickupLocation', _ride->>'dropoffLocation', (_ride->>'travelDate')::date,
      (_ride->>'pickupTime')::time, (_ride->>'passengerCount')::integer,
      _ride->>'luggageDetails', coalesce(_ride->>'notes', '')
    );
  ELSE
    reply := public.create_ride_enquiry(
      unit, key, _ride->>'name', email, phone, _subject, _ride->>'service',
      _ride->>'pickupLocation', _ride->>'dropoffLocation', (_ride->>'travelDate')::date,
      (_ride->>'pickupTime')::time, (_ride->>'passengerCount')::integer,
      coalesce(_ride->>'vehiclePreference',''), coalesce(_ride->>'notes','')
    );
  END IF;

  IF (reply->>'duplicate')::boolean THEN
    IF existing.id IS NULL THEN RAISE EXCEPTION 'submission source conflict'; END IF;
  ELSE
    UPDATE public.ride_requests
    SET intake_source = 'connect-qr', coupon_code = 'SKYRUNFIRST10', first_ride_offer_eligible = eligible
    WHERE business_unit_id = unit AND submission_key = key;
  END IF;
  RETURN reply;
END;
$$;

-- Serialize booking creation against offer claims even when the other booking
-- comes from the ordinary, non-promotional workflow.
CREATE FUNCTION public.guard_first_ride_booking() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE contact public.customers%ROWTYPE;
BEGIN
  IF NEW.business_unit_id <> '00000000-0000-0000-0000-000000000002' THEN RETURN NEW; END IF;
  SELECT * INTO contact FROM public.customers WHERE id = NEW.customer_id AND business_unit_id = NEW.business_unit_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  PERFORM public.lock_first_ride_contact(contact.business_unit_id, contact.email, contact.phone);
  IF EXISTS (SELECT 1 FROM public.ride_requests r WHERE r.id = NEW.ride_request_id AND r.first_ride_offer_eligible)
    AND NOT public.first_ride_available(contact.business_unit_id, contact.email, contact.phone, NEW.ride_request_id)
    THEN RAISE EXCEPTION 'first ride offer no longer available'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER first_ride_booking_guard BEFORE INSERT ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.guard_first_ride_booking();

ALTER FUNCTION public.review_regular_ride(uuid,uuid,integer,text,numeric,text,text,text)
  RENAME TO review_regular_ride_at_net;
CREATE FUNCTION public.review_regular_ride(
  _id uuid, _operation uuid, _expected integer, _action text, _amount numeric DEFAULT NULL,
  _basis text DEFAULT NULL, _availability text DEFAULT NULL, _reason text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  eligible boolean;
  stored_version integer;
  stored_base numeric;
  result uuid;
BEGIN
  -- The existing review RPC still owns permissions, state, and idempotency.
  SELECT r.first_ride_offer_eligible, a.version, a.offer_base_amount
  INTO eligible, stored_version, stored_base
  FROM public.regular_ride_approvals a JOIN public.ride_requests r ON r.id=a.ride_request_id
  WHERE a.ride_request_id=_id AND public.can_manage_booking(a.business_unit_id) FOR UPDATE OF a;
  IF eligible IS DISTINCT FROM true OR _action NOT IN ('price','approve') THEN
    RETURN public.review_regular_ride_at_net(_id,_operation,_expected,_action,_amount,_basis,_availability,_reason);
  END IF;
  IF _amount IS NULL OR _amount <= 0 OR _amount > 99999999.99 OR _amount <> round(_amount,2)
    THEN RAISE EXCEPTION 'valid base fare required'; END IF;
  IF stored_version <> _expected AND stored_base IS DISTINCT FROM _amount
    THEN RAISE EXCEPTION 'base fare changed'; END IF;
  result := public.review_regular_ride_at_net(_id,_operation,_expected,_action,
    _amount - round(_amount / 10, 2),_basis,_availability,_reason);
  IF stored_version = _expected THEN
    UPDATE public.regular_ride_approvals SET offer_base_amount=_amount WHERE ride_request_id=_id;
  END IF;
  RETURN result;
END;
$$;

ALTER FUNCTION public.save_quote_draft(uuid,uuid,numeric,text,timestamptz,text,timestamptz)
  RENAME TO save_quote_draft_at_net;
CREATE FUNCTION public.save_quote_draft(
  _quote_id uuid, _ride_request_id uuid, _amount numeric, _currency text, _valid_until timestamptz,
  _notes text, _expected_updated_at timestamptz DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  contact public.customers%ROWTYPE;
  old_base numeric;
  old_version timestamptz;
  result uuid;
BEGIN
  SELECT c.* INTO contact
  FROM public.ride_requests r JOIN public.customers c ON c.id=r.customer_id AND c.business_unit_id=r.business_unit_id
  WHERE r.id=_ride_request_id AND r.first_ride_offer_eligible
    AND public.is_staff(auth.uid())
    AND (public.is_super_admin(auth.uid()) OR r.business_unit_id = ANY(public.current_user_business_unit_ids()))
  FOR UPDATE OF r;
  IF NOT FOUND THEN
    RETURN public.save_quote_draft_at_net(_quote_id,_ride_request_id,_amount,_currency,_valid_until,_notes,_expected_updated_at);
  END IF;
  IF _currency IS DISTINCT FROM 'USD' OR _amount IS NULL OR _amount <= 0
    OR _amount > 99999999.99 OR _amount <> round(_amount,2)
    THEN RAISE EXCEPTION 'valid USD base fare required'; END IF;
  PERFORM public.lock_first_ride_contact(contact.business_unit_id,contact.email,contact.phone);
  IF NOT public.first_ride_available(contact.business_unit_id,contact.email,contact.phone,_ride_request_id)
    THEN RAISE EXCEPTION 'first ride offer no longer available'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('quote:' || _quote_id::text, 0));
  SELECT offer_base_amount, updated_at INTO old_base, old_version FROM public.quotes WHERE id=_quote_id FOR UPDATE;
  IF old_base IS NOT NULL AND old_base <> _amount AND old_version IS DISTINCT FROM _expected_updated_at
    THEN RAISE EXCEPTION 'draft changed; refresh before editing'; END IF;
  result := public.save_quote_draft_at_net(_quote_id,_ride_request_id,_amount - round(_amount / 10,2),
    _currency,_valid_until,_notes,_expected_updated_at);
  UPDATE public.quotes SET offer_base_amount=_amount WHERE id=result AND offer_base_amount IS DISTINCT FROM _amount;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.first_ride_phone(text), public.lock_first_ride_contact(uuid,text,text),
  public.first_ride_available(uuid,text,text,uuid), public.guard_first_ride_booking(),
  public.submit_first_ride_offer(jsonb,text), public.review_regular_ride_at_net(uuid,uuid,integer,text,numeric,text,text,text),
  public.save_quote_draft_at_net(uuid,uuid,numeric,text,timestamptz,text,timestamptz),
  public.review_regular_ride(uuid,uuid,integer,text,numeric,text,text,text),
  public.save_quote_draft(uuid,uuid,numeric,text,timestamptz,text,timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_first_ride_offer(jsonb,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.review_regular_ride(uuid,uuid,integer,text,numeric,text,text,text),
  public.save_quote_draft(uuid,uuid,numeric,text,timestamptz,text,timestamptz) TO authenticated;
-- The expression index also runs for operations which insert ordinary customers.
GRANT EXECUTE ON FUNCTION public.first_ride_phone(text) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
