-- CP 4.2B.1 — REVIEW ONLY until deployment sequence is approved.
-- Customer App database only; never Stock Control or Vendor database.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.orders
  ADD COLUMN checkout_submission_hash text,
  ADD COLUMN checkout_request_hash text;
ALTER TABLE public.orders ADD CONSTRAINT orders_checkout_hash_pair_check CHECK (
  (checkout_submission_hash IS NULL AND checkout_request_hash IS NULL)
  OR (checkout_submission_hash IS NOT NULL AND checkout_request_hash IS NOT NULL
      AND checkout_submission_hash ~ '^[0-9a-f]{64}$' AND checkout_request_hash ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX orders_checkout_submission_hash_key ON public.orders (checkout_submission_hash);
COMMIT;
