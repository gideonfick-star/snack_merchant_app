-- Additive foundation only. Does not modify existing orders, credits or inventory.
BEGIN;
CREATE TABLE public.customer_order_cancellations (
 order_id bigint PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT,
 order_number text NOT NULL CHECK (btrim(order_number) <> ''),
 order_revision integer NOT NULL CHECK (order_revision >= 0),
 amount_cents bigint NOT NULL CHECK (amount_cents > 0),
 cash_paid_cents bigint NOT NULL CHECK (cash_paid_cents >= 0),
 applied_credit_cents bigint NOT NULL CHECK (applied_credit_cents >= 0),
 payment_method text NOT NULL CHECK (payment_method IN ('PayFast','EFT','EFT / Proof of Payment')),
 provider_payment_id text,
 reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
 disposition text NOT NULL CHECK (disposition IN ('REFUND','CREDIT')),
 stage text NOT NULL DEFAULT 'PREPARED' CHECK (stage IN ('PREPARED','STOCK_PENDING','STOCK_CONFIRMED','SETTLEMENT_PENDING','COMPLETED','REVIEW_REQUIRED')),
 stock_sale_id uuid,
 stock_void_reference text,
 settlement_reference text,
 recorded_by text NOT NULL CHECK (btrim(recorded_by) <> ''),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT customer_cancellation_funding_matches_total
 CHECK (
  cash_paid_cents + applied_credit_cents = amount_cents
 ),
 CONSTRAINT customer_cancellation_provider_reference
 CHECK (
  (
   payment_method='PayFast'
   AND cash_paid_cents>0
   AND provider_payment_id IS NOT NULL
   AND btrim(provider_payment_id)<>''
  )
  OR
  (
   (payment_method<>'PayFast' OR cash_paid_cents=0)
   AND provider_payment_id IS NULL
  )
 ),
 CHECK (stage NOT IN ('STOCK_CONFIRMED','SETTLEMENT_PENDING','COMPLETED') OR stock_sale_id IS NOT NULL),
 CHECK (stage <> 'COMPLETED' OR (stock_void_reference IS NOT NULL AND btrim(stock_void_reference)<>'' AND settlement_reference IS NOT NULL AND btrim(settlement_reference)<>''))
);
CREATE FUNCTION public.validate_customer_cancellation_funding()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
 original public.orders%ROWTYPE;
 total_value numeric;
 cash_value numeric;
 credit_value numeric;
 ledger_value numeric;
 ledger_accounts bigint;
 matching_accounts bigint;
BEGIN

 IF TG_OP='UPDATE' THEN

  IF NEW.order_id IS DISTINCT FROM OLD.order_id
   OR NEW.order_number IS DISTINCT FROM OLD.order_number
   OR NEW.order_revision IS DISTINCT FROM OLD.order_revision
   OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents
   OR NEW.cash_paid_cents IS DISTINCT FROM OLD.cash_paid_cents
   OR NEW.applied_credit_cents IS DISTINCT FROM OLD.applied_credit_cents
   OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
   OR NEW.provider_payment_id IS DISTINCT FROM OLD.provider_payment_id
  THEN
   RAISE EXCEPTION
    'Original cancellation financial evidence cannot be changed'
    USING ERRCODE='55000';
  END IF;

  RETURN NEW;

 END IF;

 SELECT *
 INTO original
 FROM public.orders
 WHERE id=NEW.order_id
 FOR UPDATE;

 IF NOT FOUND THEN
  RAISE EXCEPTION 'Original order not found';
 END IF;

 IF original.payment_status IS DISTINCT FROM 'Paid'
  OR original.order_number IS DISTINCT FROM NEW.order_number
  OR original.revision_number IS DISTINCT FROM NEW.order_revision
  OR original.payment_method IS DISTINCT FROM NEW.payment_method
 THEN
  RAISE EXCEPTION
   'Original order or payment requires reconciliation'
   USING ERRCODE='55000';
 END IF;

 total_value := original.total_amount;
 credit_value := COALESCE(original.credit_applied,0);

 IF credit_value>0 AND original.amount_paid IS NULL THEN
  RAISE EXCEPTION
   'Actual cash payment must be recorded for credit-funded orders';
 END IF;

 cash_value := COALESCE(
  original.amount_paid,
  original.total_amount
 );

 IF total_value IS NULL
  OR cash_value IS NULL
  OR total_value<=0
  OR cash_value<0
  OR credit_value<0
  OR total_value*100<>trunc(total_value*100)
  OR cash_value*100<>trunc(cash_value*100)
  OR credit_value*100<>trunc(credit_value*100)
  OR cash_value+credit_value<>total_value
  OR total_value*100<>NEW.amount_cents
  OR COALESCE(original.amount_refunded,0)<>0
  OR COALESCE(original.amount_credited,0)<>0
 THEN
  RAISE EXCEPTION
   'Original cancellation financial amounts do not reconcile'
   USING ERRCODE='55000';
 END IF;

 IF credit_value>0 THEN

  -- Same financial identity lock used by credit issuance,
  -- application and restoration.

  PERFORM pg_advisory_xact_lock(
   hashtextextended('tsm-customer-credit-identity',0)
  );

  SELECT
   COUNT(DISTINCT credit_account_id),
   COALESCE(SUM(
    CASE
     WHEN transaction_type='APPLIED'
     THEN amount
     WHEN transaction_type='REVERSED_APPLICATION'
     THEN -amount
     ELSE 0
    END
   ),0)
  INTO ledger_accounts,ledger_value
  FROM public.customer_credit_transactions
  WHERE order_id=original.id
   AND transaction_type IN (
    'APPLIED','REVERSED_APPLICATION'
   );

  IF ledger_accounts<>1 OR ledger_value<>credit_value THEN
   RAISE EXCEPTION
    'Applied customer credit ledger does not match the order'
    USING ERRCODE='55000';
  END IF;

  IF COALESCE(btrim(original.customer_email),'')=''
   OR COALESCE(btrim(original.customer_phone),'')=''
  THEN
   RAISE EXCEPTION
    'Customer credit identity requires reconciliation';
  END IF;

  SELECT COUNT(*)
  INTO matching_accounts
  FROM public.customer_credit_accounts a
  WHERE lower(btrim(a.customer_email)) =
        lower(btrim(original.customer_email))
   AND btrim(a.customer_phone) =
       btrim(original.customer_phone)
   AND EXISTS (
    SELECT 1
    FROM public.customer_credit_transactions t
    WHERE t.credit_account_id=a.id
     AND t.order_id=original.id
     AND t.transaction_type='APPLIED'
   );

  IF matching_accounts<>1 THEN
   RAISE EXCEPTION
    'Original customer credit account requires reconciliation'
    USING ERRCODE='55000';
  END IF;

 END IF;

 NEW.cash_paid_cents := (cash_value*100)::bigint;
 NEW.applied_credit_cents := (credit_value*100)::bigint;

 RETURN NEW;

END;
$$;

CREATE TRIGGER validate_customer_cancellation_funding
 BEFORE INSERT OR UPDATE
 ON public.customer_order_cancellations
 FOR EACH ROW
 EXECUTE FUNCTION public.validate_customer_cancellation_funding();

ALTER TABLE public.customer_order_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_order_cancellations FROM PUBLIC, anon, authenticated;
COMMIT;
