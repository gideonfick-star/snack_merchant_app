-- Isolated database only until approved. Apply CP4B1 first.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE public.customer_payment_attempts (
 order_id bigint PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT,
 amount_cents bigint NOT NULL CHECK (amount_cents > 0),
 created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.customer_payment_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_payment_attempts FROM PUBLIC, anon, authenticated;
COMMIT;
