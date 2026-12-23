ALTER TABLE public.km16_membership_orders
 DROP CONSTRAINT km16_membership_orders_license_external_check,
 ADD CONSTRAINT km16_membership_orders_license_external_check CHECK (
   license_external OR (product_id IS NOT NULL AND (
     product_id LIKE 'stage-%' OR
     (product_id IN ('essai','essai-saint-jean') AND total_cents = 0)
   ))
 );