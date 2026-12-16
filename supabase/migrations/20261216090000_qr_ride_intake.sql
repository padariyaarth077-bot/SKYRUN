BEGIN;

ALTER TABLE public.ride_requests
  ADD COLUMN intake_source text,
  ADD COLUMN coupon_code text,
  ADD CONSTRAINT ride_request_offer_pair CHECK (
    (intake_source IS NULL AND coupon_code IS NULL)
    OR (
      intake_source IS NOT NULL AND coupon_code IS NOT NULL
      AND intake_source = 'connect-qr' AND coupon_code = 'DEMO10'
    )
  );

-- Preserve the existing intake, retry, and notification behavior. Add the
-- campaign fields to the same transaction as the booking request.
CREATE FUNCTION public.submit_qr_ride(_ride jsonb, _subject text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  unit constant uuid := '00000000-0000-0000-0000-000000000002';
  key uuid := (_ride->>'submissionKey')::uuid;
  request_result jsonb;
  request_row public.ride_requests%ROWTYPE;
BEGIN
  IF _ride->>'categoryCode' IS NOT NULL THEN
    request_result := public.submit_regular_ride(
      key, _ride->>'categoryCode', _ride->>'name', _ride->>'email', _ride->>'phone',
      _ride->>'service', _ride->>'pickupLocation', _ride->>'dropoffLocation',
      (_ride->>'travelDate')::date, (_ride->>'pickupTime')::time,
      (_ride->>'passengerCount')::integer, _ride->>'luggageDetails', coalesce(_ride->>'notes', '')
    );
  ELSE
    request_result := public.create_ride_enquiry(
      unit, key, _ride->>'name', _ride->>'email', _ride->>'phone', _subject,
      _ride->>'service', _ride->>'pickupLocation', _ride->>'dropoffLocation',
      (_ride->>'travelDate')::date, (_ride->>'pickupTime')::time,
      (_ride->>'passengerCount')::integer, coalesce(_ride->>'vehiclePreference', ''),
      coalesce(_ride->>'notes', '')
    );
  END IF;

  SELECT * INTO STRICT request_row FROM public.ride_requests
  WHERE business_unit_id = unit AND submission_key = key FOR UPDATE;

  IF (request_result->>'duplicate')::boolean THEN
    IF request_row.intake_source IS DISTINCT FROM 'connect-qr'
      OR request_row.coupon_code IS DISTINCT FROM 'DEMO10' THEN
      RAISE EXCEPTION 'submission source conflict';
    END IF;
  ELSE
    UPDATE public.ride_requests
    SET intake_source = 'connect-qr', coupon_code = 'DEMO10'
    WHERE id = request_row.id;
  END IF;
  RETURN request_result;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_qr_ride(jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_qr_ride(jsonb, text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
