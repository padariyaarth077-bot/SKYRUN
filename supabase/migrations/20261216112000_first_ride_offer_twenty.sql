BEGIN;

ALTER TABLE public.ride_requests
  DROP CONSTRAINT ride_request_offer_pair,
  ADD CONSTRAINT ride_request_offer_pair CHECK (
    (intake_source IS NULL AND coupon_code IS NULL AND first_ride_offer_eligible IS NULL)
    OR (intake_source IS NOT NULL AND intake_source = 'connect-qr' AND coupon_code IS NOT NULL AND (
      (coupon_code = 'DEMO10' AND first_ride_offer_eligible IS NULL)
      OR (coupon_code IN ('SKYRUNFIRST10', 'SKYRUNFIRST20') AND first_ride_offer_eligible IS NOT NULL)
    ))
  );

CREATE OR REPLACE FUNCTION public.submit_first_ride_offer(_ride jsonb, _subject text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  unit constant uuid := '00000000-0000-0000-0000-000000000002';
  key uuid := (_ride->>'submissionKey')::uuid;
  email text := _ride->>'email';
  phone text := _ride->>'phone';
  code constant text := coalesce(_ride->>'coupon', 'SKYRUNFIRST10');
  reply jsonb;
  existing public.ride_requests%ROWTYPE;
  eligible boolean;
BEGIN
  IF code NOT IN ('SKYRUNFIRST10', 'SKYRUNFIRST20') THEN
    RAISE EXCEPTION 'invalid first ride coupon';
  END IF;
  IF key IS NULL OR nullif(btrim(email),'') IS NULL OR public.first_ride_phone(phone) IS NULL
    THEN RAISE EXCEPTION 'booking contact required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(key::text)::bigint);
  SELECT * INTO existing FROM public.ride_requests WHERE business_unit_id = unit AND submission_key = key;
  IF FOUND THEN
    IF existing.coupon_code IS DISTINCT FROM code THEN RAISE EXCEPTION 'submission source conflict'; END IF;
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
    SET intake_source = 'connect-qr', coupon_code = code, first_ride_offer_eligible = eligible
    WHERE business_unit_id = unit AND submission_key = key;
  END IF;
  RETURN reply;
END;
$$;

-- The loyalty module wraps these pricing functions. Replace the inner pricing
-- functions where loyalty is installed and the original functions elsewhere.
DO $migration$
BEGIN
  EXECUTE replace($definition$
CREATE OR REPLACE FUNCTION public.__pricing_function__(
  _id uuid, _operation uuid, _expected integer, _action text, _amount numeric DEFAULT NULL,
  _basis text DEFAULT NULL, _availability text DEFAULT NULL, _reason text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  eligible boolean;
  code text;
  stored_version integer;
  stored_base numeric;
  result uuid;
BEGIN
  -- The existing review RPC still owns permissions, state, and idempotency.
  SELECT r.first_ride_offer_eligible, r.coupon_code, a.version, a.offer_base_amount
  INTO eligible, code, stored_version, stored_base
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
    _amount - round(_amount * CASE WHEN code = 'SKYRUNFIRST20' THEN 0.20 ELSE 0.10 END, 2),_basis,_availability,_reason);
  IF stored_version = _expected THEN
    UPDATE public.regular_ride_approvals SET offer_base_amount=_amount WHERE ride_request_id=_id;
  END IF;
  RETURN result;
END;
$$;
$definition$, '__pricing_function__',
    CASE WHEN to_regprocedure('public.review_regular_ride_with_first_offer(uuid,uuid,integer,text,numeric,text,text,text)') IS NOT NULL
      THEN 'review_regular_ride_with_first_offer' ELSE 'review_regular_ride' END);

  EXECUTE replace($definition$
CREATE OR REPLACE FUNCTION public.__pricing_function__(
  _quote_id uuid, _ride_request_id uuid, _amount numeric, _currency text, _valid_until timestamptz,
  _notes text, _expected_updated_at timestamptz DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  contact public.customers%ROWTYPE;
  code text;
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
  SELECT coupon_code INTO code FROM public.ride_requests WHERE id = _ride_request_id;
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
  result := public.save_quote_draft_at_net(_quote_id,_ride_request_id,_amount - round(_amount * CASE WHEN code = 'SKYRUNFIRST20' THEN 0.20 ELSE 0.10 END, 2),
    _currency,_valid_until,_notes,_expected_updated_at);
  UPDATE public.quotes SET offer_base_amount=_amount WHERE id=result AND offer_base_amount IS DISTINCT FROM _amount;
  RETURN result;
END;
$$;
$definition$, '__pricing_function__',
    CASE WHEN to_regprocedure('public.save_quote_draft_with_first_offer(uuid,uuid,numeric,text,timestamptz,text,timestamptz)') IS NOT NULL
      THEN 'save_quote_draft_with_first_offer' ELSE 'save_quote_draft' END);
END;
$migration$;

NOTIFY pgrst, 'reload schema';
COMMIT;
