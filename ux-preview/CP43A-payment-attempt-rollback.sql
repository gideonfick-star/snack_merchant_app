-- Disable feature and drain writers first. Never erase an allocated attempt.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.customer_payment_attempts IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.customer_payment_attempts) THEN
  RAISE EXCEPTION 'Payment attempts exist; retain the ledger for reconciliation';
 END IF;
END $$;
DROP TABLE public.customer_payment_attempts;
COMMIT;
