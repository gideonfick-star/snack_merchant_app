-- Apply only after DE.2 migration, before enabling DE.4. No historical rows changed.
BEGIN;
CREATE UNIQUE INDEX customer_cancellation_settlement_reference_unique
 ON public.customer_order_cancellations(settlement_reference) WHERE settlement_reference IS NOT NULL;
CREATE FUNCTION public.guard_customer_order_cancellation() RETURNS trigger
 LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.customer_order_cancellations WHERE order_id=OLD.id) THEN
   IF TG_OP='UPDATE' AND current_setting('tsm.cancellation_finalize',true)=OLD.id::text
      AND OLD.payment_status='Paid' AND NEW.order_status='Cancelled' AND NEW.payment_status='Cancelled'
      AND NEW.stock_sync_status='VOIDED' AND NEW.id=OLD.id THEN RETURN NEW; END IF;
   RAISE EXCEPTION 'Order locked for cancellation reconciliation' USING ERRCODE='55000';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER guard_customer_order_cancellation BEFORE UPDATE OR DELETE ON public.orders
 FOR EACH ROW EXECUTE FUNCTION public.guard_customer_order_cancellation();
COMMIT;
