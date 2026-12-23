BEGIN;

ALTER TABLE public.ride_requests
  ADD COLUMN offer_email_user_id uuid,
  ADD COLUMN offer_email_verified_at timestamptz,
  ADD CONSTRAINT ride_request_offer_email_pair CHECK (
    (offer_email_user_id IS NULL AND offer_email_verified_at IS NULL)
    OR (offer_email_user_id IS NOT NULL AND offer_email_verified_at IS NOT NULL
      AND coupon_code IS NOT DISTINCT FROM 'SKYRUNFIRST20')
  );
CREATE INDEX ride_request_offer_email_user ON public.ride_requests(business_unit_id, offer_email_user_id)
  WHERE offer_email_user_id IS NOT NULL;

CREATE FUNCTION public.first_ride_available_for_account(_unit uuid, _email text, _phone text, _request uuid, _account uuid)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path = '' AS $$
  WITH matched AS MATERIALIZED (
    SELECT id FROM public.customers
    WHERE business_unit_id = _unit AND (
      (email IS NOT NULL AND lower(btrim(email)) = nullif(lower(btrim(_email)), ''))
      OR (phone IS NOT NULL AND public.first_ride_phone(phone) = public.first_ride_phone(_phone))
    )
  )
  SELECT NOT EXISTS (
    SELECT 1 FROM public.bookings b
    LEFT JOIN public.ride_requests origin ON origin.id = b.ride_request_id
    WHERE b.business_unit_id = _unit AND b.status <> 'CANCELLED'
      AND (_request IS NULL OR b.ride_request_id IS DISTINCT FROM _request)
      AND (b.customer_id IN (SELECT id FROM matched) OR origin.offer_email_user_id = _account)
  ) AND NOT EXISTS (
    SELECT 1 FROM public.ride_requests r
    LEFT JOIN public.leads l ON l.id = r.lead_id
    WHERE r.business_unit_id = _unit AND r.id IS DISTINCT FROM _request AND r.first_ride_offer_eligible
      AND (r.customer_id IN (SELECT id FROM matched) OR r.offer_email_user_id = _account)
      AND r.status IN ('SUBMITTED','UNDER_REVIEW','QUOTE_PENDING','QUOTED','ACCEPTED')
      AND (l.id IS NULL OR l.status NOT IN ('SPAM','LOST'))
      AND (r.travel_date >= (now() AT TIME ZONE 'America/Chicago')::date
           OR EXISTS (SELECT 1 FROM public.quotes q WHERE q.ride_request_id = r.id AND q.status IN ('DRAFT','SENT') AND q.valid_until > now()))
  );
$$;

CREATE OR REPLACE FUNCTION public.first_ride_available(_unit uuid, _email text, _phone text, _request uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path = '' AS $$
  SELECT public.first_ride_available_for_account(_unit, _email, _phone, _request, (
    SELECT offer_email_user_id FROM public.ride_requests WHERE id = _request AND business_unit_id = _unit
  ));
$$;

CREATE OR REPLACE FUNCTION public.submit_first_ride_offer(_ride jsonb, _subject text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  unit constant uuid := '00000000-0000-0000-0000-000000000002';
  key uuid := (_ride->>'submissionKey')::uuid;
  contact_email text := _ride->>'email';
  phone text := _ride->>'phone';
  code constant text := coalesce(_ride->>'coupon', 'SKYRUNFIRST10');
  account uuid := nullif(_ride->>'verifiedOfferAccount', '')::uuid;
  reply jsonb;
  existing public.ride_requests%ROWTYPE;
  eligible boolean;
BEGIN
  IF code NOT IN ('SKYRUNFIRST10', 'SKYRUNFIRST20') THEN
    RAISE EXCEPTION 'invalid first ride coupon';
  END IF;
  IF key IS NULL OR nullif(btrim(contact_email),'') IS NULL OR public.first_ride_phone(phone) IS NULL
    THEN RAISE EXCEPTION 'booking contact required'; END IF;
  IF code = 'SKYRUNFIRST20' THEN
    IF NOT EXISTS (
      SELECT 1 FROM auth.users u
      WHERE u.id = account AND u.email_confirmed_at IS NOT NULL
        AND lower(btrim(u.email)) = lower(btrim(contact_email))
        AND NOT u.is_anonymous
    ) THEN
      RAISE EXCEPTION 'verified offer email required';
    END IF;
  ELSE
    account := NULL;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(key::text)::bigint);
  SELECT * INTO existing FROM public.ride_requests WHERE business_unit_id = unit AND submission_key = key;
  IF FOUND THEN
    IF existing.coupon_code IS DISTINCT FROM code OR
      (existing.offer_email_user_id IS NOT NULL AND existing.offer_email_user_id IS DISTINCT FROM account)
      THEN RAISE EXCEPTION 'submission source conflict'; END IF;
    eligible := existing.first_ride_offer_eligible;
  ELSE
    PERFORM public.lock_first_ride_contact(unit, contact_email, phone);
    IF account IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('first-ride/account/' || account::text, 0));
    END IF;
    eligible := public.first_ride_available_for_account(unit, contact_email, phone, NULL, account);
  END IF;

  IF _ride->>'categoryCode' IS NOT NULL THEN
    reply := public.submit_regular_ride(
      key, _ride->>'categoryCode', _ride->>'name', contact_email, phone, _ride->>'service',
      _ride->>'pickupLocation', _ride->>'dropoffLocation', (_ride->>'travelDate')::date,
      (_ride->>'pickupTime')::time, (_ride->>'passengerCount')::integer,
      _ride->>'luggageDetails', coalesce(_ride->>'notes', '')
    );
  ELSE
    reply := public.create_ride_enquiry(
      unit, key, _ride->>'name', contact_email, phone, _subject, _ride->>'service',
      _ride->>'pickupLocation', _ride->>'dropoffLocation', (_ride->>'travelDate')::date,
      (_ride->>'pickupTime')::time, (_ride->>'passengerCount')::integer,
      coalesce(_ride->>'vehiclePreference',''), coalesce(_ride->>'notes','')
    );
  END IF;

  IF (reply->>'duplicate')::boolean THEN
    IF existing.id IS NULL THEN RAISE EXCEPTION 'submission source conflict'; END IF;
  ELSE
    UPDATE public.ride_requests
    SET intake_source = 'connect-qr', coupon_code = code, first_ride_offer_eligible = eligible,
        offer_email_user_id = account,
        offer_email_verified_at = CASE WHEN account IS NOT NULL THEN now() END
    WHERE business_unit_id = unit AND submission_key = key;
  END IF;
  IF code = 'SKYRUNFIRST20' THEN
    RETURN reply || jsonb_build_object('offerEligible', eligible);
  END IF;
  RETURN reply;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_first_ride_booking() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  contact public.customers%ROWTYPE;
  account uuid;
BEGIN
  IF NEW.business_unit_id <> '00000000-0000-0000-0000-000000000002' THEN RETURN NEW; END IF;
  SELECT * INTO contact FROM public.customers WHERE id = NEW.customer_id AND business_unit_id = NEW.business_unit_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  PERFORM public.lock_first_ride_contact(contact.business_unit_id, contact.email, contact.phone);
  SELECT r.offer_email_user_id INTO account
  FROM public.ride_requests r WHERE r.id = NEW.ride_request_id AND r.first_ride_offer_eligible;
  IF FOUND THEN
    IF account IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('first-ride/account/' || account::text, 0));
    END IF;
    IF NOT public.first_ride_available_for_account(contact.business_unit_id, contact.email, contact.phone, NEW.ride_request_id, account)
      THEN RAISE EXCEPTION 'first ride offer no longer available'; END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.first_ride_available_for_account(uuid,text,text,uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
