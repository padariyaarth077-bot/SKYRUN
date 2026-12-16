BEGIN;

ALTER TABLE public.customers
  ADD COLUMN customer_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE;
ALTER TABLE public.quotes
  ADD COLUMN quote_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE;

-- Keep the original provider body for deliveries that already have an idempotency key.
ALTER TABLE public.quote_deliveries
  ADD COLUMN premium_template boolean NOT NULL DEFAULT false;
ALTER TABLE public.quote_deliveries ALTER COLUMN premium_template SET DEFAULT true;

ALTER TABLE public.leads ADD COLUMN staff_reference text UNIQUE;
ALTER TABLE public.ride_requests ADD COLUMN staff_reference text UNIQUE;
ALTER TABLE public.bookings ADD COLUMN staff_reference text UNIQUE;

-- The original references still work for lookup, retries and previously sent messages.
UPDATE public.leads
SET staff_reference = public.next_enquiry_reference()
WHERE lead_number ~* '^((SR|RQ|RR)-)?[0-9a-f]{20,}$';

UPDATE public.ride_requests AS request
SET staff_reference = COALESCE(
  (SELECT COALESCE(lead.staff_reference, lead.lead_number)
   FROM public.leads AS lead WHERE lead.id = request.lead_id
     AND lead.business_unit_id = request.business_unit_id
     AND (lead.staff_reference IS NOT NULL OR lead.lead_number LIKE 'SKY-ENQ-%')
     AND NOT EXISTS (
       SELECT 1 FROM public.ride_requests AS other
       WHERE other.lead_id = request.lead_id AND other.id < request.id
         AND other.request_number ~* '^((SR|RQ|RR)-)?[0-9a-f]{20,}$'
     )),
  public.next_enquiry_reference()
)
WHERE request.request_number ~* '^((SR|RQ|RR)-)?[0-9a-f]{20,}$';

UPDATE public.bookings
SET staff_reference = public.next_booking_reference()
WHERE booking_number ~* '^((RB|BK|BKG)-)?[0-9a-f]{20,}$';

COMMIT;
