-- Disable CUSTOMER_ORDER_HISTORY_ENABLED and drain requests before rollback.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP INDEX public.customer_history_orders_email_idx;
DROP TABLE public.customer_history_challenges;
COMMIT;
