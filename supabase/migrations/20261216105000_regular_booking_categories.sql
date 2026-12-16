BEGIN;

-- These match the four tiers advertised in the public fleet catalogue.
-- Staff still verify fleet availability for every request.
INSERT INTO public.vehicle_categories (
  business_unit_id, name, slug, regular_booking_code,
  passenger_capacity, luggage_capacity, display_order, is_visible
)
SELECT
  unit.id, category.name, category.code, category.code,
  category.passengers, category.luggage, category.display_order, true
FROM public.business_units AS unit
CROSS JOIN (VALUES
  ('Regular Sedan', 'regular-sedan', 3, 2, 1),
  ('Luxury Sedan', 'luxury-sedan', 3, 2, 2),
  ('Regular SUV', 'regular-suv', 6, 4, 3),
  ('Luxury SUV', 'luxury-suv', 6, 4, 4)
) AS category(name, code, passengers, luggage, display_order)
WHERE unit.id = '00000000-0000-0000-0000-000000000002'
ON CONFLICT (business_unit_id, regular_booking_code)
  WHERE regular_booking_code IS NOT NULL DO NOTHING;

COMMIT;
