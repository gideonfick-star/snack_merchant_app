BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE public.customer_history_challenges (
 id text PRIMARY KEY CHECK (id ~ '^[0-9a-f]{48}$'),
 email_hash text NOT NULL CHECK (email_hash ~ '^[0-9a-f]{64}$'),
 code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at timestamptz NOT NULL,
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
 consumed_at timestamptz
);
ALTER TABLE public.customer_history_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_history_challenges FROM PUBLIC, anon, authenticated;
CREATE INDEX customer_history_challenges_created_idx ON public.customer_history_challenges(created_at);
CREATE INDEX customer_history_orders_email_idx ON public.orders(lower(btrim(customer_email))) WHERE customer_email IS NOT NULL;
COMMIT;
