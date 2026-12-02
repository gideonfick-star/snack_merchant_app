-- Apply only after CP4B1 and CP43A, in an isolated database first.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.customer_payment_attempts ADD COLUMN provider_payment_id text;
CREATE UNIQUE INDEX customer_payment_attempts_provider_id_key ON public.customer_payment_attempts(provider_payment_id);
COMMIT;
