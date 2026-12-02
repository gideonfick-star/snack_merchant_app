-- Disable gateway, drain writers and reconcile outstanding payments first.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.customer_payment_attempts IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.customer_payment_attempts) THEN RAISE EXCEPTION 'Retain payment ledger; attempts exist'; END IF; END $$;
DROP INDEX public.customer_payment_attempts_provider_id_key;
ALTER TABLE public.customer_payment_attempts DROP COLUMN provider_payment_id;
COMMIT;
