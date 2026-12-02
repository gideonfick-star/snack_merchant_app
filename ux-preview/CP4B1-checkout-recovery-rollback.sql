-- REVIEW ONLY. First disable the feature, stop/drain all writers using it,
-- and restore the previous application version. Never remove live recovery data.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.orders IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.orders WHERE checkout_submission_hash IS NOT NULL OR checkout_request_hash IS NOT NULL) THEN
    RAISE EXCEPTION 'Recovery data exists. Retain the migration and reconcile existing orders; rollback refused.';
  END IF;
END $$;
DROP INDEX public.orders_checkout_submission_hash_key;
ALTER TABLE public.orders DROP CONSTRAINT orders_checkout_hash_pair_check,
  DROP COLUMN checkout_submission_hash, DROP COLUMN checkout_request_hash;
COMMIT;
