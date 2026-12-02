-- CP 4 diagnostic only. Run only when instructed, in the CUSTOMER APP database SQL editor.
-- No inserts, updates, deletes, DDL, actual customer details, or payment credentials.
-- Result 1: inspect defaults and types for the existing orders table.
SELECT column_name, data_type, character_maximum_length, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'orders'
  AND column_name IN ('id','order_number','order_type','payment_method','order_status','payment_status','stock_sync_status','total_amount','delivery_fee','created_at','updated_at')
ORDER BY ordinal_position;
-- Result 2: inspect key and check constraints.
SELECT conname AS constraint_name, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.orders'::regclass
ORDER BY conname;
-- Result 3: inspect index definitions (no row contents).
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'orders'
ORDER BY indexname;
-- Result 4: aggregate historical status and payment labels; no personal data.
SELECT order_type, payment_method, order_status, payment_status, COUNT(*) AS order_count
FROM public.orders
GROUP BY order_type, payment_method, order_status, payment_status
ORDER BY order_type, payment_method, order_status, payment_status;
