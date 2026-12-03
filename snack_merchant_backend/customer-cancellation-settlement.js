'use strict';
const {cancellationAmounts,validateRefund,restoreAppliedCredit}=require('./customer-credit-cancellation');
const {preview}=require('./customer-cancellation');
const {stockClient,reconcileStock}=require('./customer-cancellation-stock');
function fail(message,status=409){throw Object.assign(new Error(message),{status});}
function orderId(value){if(!/^[1-9]\d{0,17}$/.test(String(value)))fail('Invalid order ID.',400);return String(value);}
function text(value,max){return typeof value==='string'&&value.trim().length<=max?value.trim():'';}
function money(value){const n=Number(value),c=Math.round(n*100);if(!Number.isSafeInteger(c)||c<0||Math.abs(n*100-c)>1e-6)fail('Invalid stored payment amount.');return c;}
function summary(r){return r?{stage:r.stage,orderNumber:r.order_number,reason:r.reason,disposition:r.disposition,amountCents:Number(r.amount_cents),revision:Number(r.order_revision),stockReference:r.stock_void_reference||null,settlementReference:r.settlement_reference||null}:null;}
async function transaction(pool,fn){const db=await pool.connect();try{await db.query('BEGIN');const result=await fn(db);await db.query('COMMIT');return result;}catch(e){try{await db.query('ROLLBACK');}catch{}throw e;}finally{db.release();}}
async function state(pool,id,enabled){
 id=orderId(id);

 const {rows:[request]}=await pool.query(
  'SELECT * FROM public.customer_order_cancellations WHERE order_id=$1',
  [id]
 );

 if(request){
  const {rows:[order]}=await pool.query(
   'SELECT * FROM public.orders WHERE id=$1',
   [id]
  );

  if(!order)fail('Original order not found.',404);

  let cash,credit;

  if(request.stage==='COMPLETED'){
   cash=money(order.amount_paid??0);
   credit=money(order.credit_applied??0);
  }else{
   const financial=cancellationAmounts(order,request.disposition);
   cash=financial.cashPaidCents;
   credit=financial.appliedCreditCents;
  }

  if(cash+credit!==Number(request.amount_cents)){
   fail('Cancellation payment amounts require reconciliation.');
  }

  return {
   request:summary(request),
   cashPaidCents:cash,
   appliedCreditCents:credit,
   executionEnabled:enabled
  };
 }

 const info=await preview(pool,id);

 return {
  totalCents:info.totalCents,
  cashPaidCents:info.cashPaidCents,
  appliedCreditCents:info.appliedCreditCents,
  revision:info.revision,
  orderNumber:info.orderNumber,
  paymentMethod:info.paymentMethod,
  request:summary(info.request),
  executionEnabled:enabled
 };
}
async function start(pool,id,input,voidStock){id=orderId(id);if(input?.confirmNotFulfilled!==true)fail('Confirm the goods have not been collected or dispatched, and any supplier fulfilment has been stopped.',400);if(input?.disposition==='CREDIT')await transaction(pool,async db=>{const {rows:[order]}=await db.query('SELECT * FROM public.orders WHERE id=$1 FOR UPDATE',[id]);if(!order)fail('Order not found.',404);await creditAccount(db,order,false);});return summary(await reconcileStock(pool,id,input,voidStock));}
async function creditAccount(db,order,create=true){const name=text(order.customer_name,500),email=text(order.customer_email,500).toLowerCase(),phone=text(order.customer_phone,100);if(!name||!email||!phone)fail('Credit requires both matching customer email and phone. Use refund or review the customer identity.');await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['tsm-customer-credit-identity']);const {rows}=await db.query('SELECT id,customer_name,customer_phone,customer_email FROM public.customer_credit_accounts WHERE lower(btrim(customer_email))=$1 OR btrim(customer_phone)=$2 FOR UPDATE',[email,phone]);if(rows.length>1||rows.some(r=>String(r.customer_email||'').trim().toLowerCase()!==email||String(r.customer_phone||'').trim()!==phone))fail('Customer credit identity is ambiguous. Review before issuing credit.');if(rows.length)return rows[0].id;if(!create)return null;const {rows:[created]}=await db.query('INSERT INTO public.customer_credit_accounts(customer_name,customer_phone,customer_email) VALUES($1,$2,$3) RETURNING id',[name,phone,email]);return created.id;}
async function settle(pool,id,input){id=orderId(id);if(input?.confirmSettlement!==true)fail('Explicit settlement confirmation is required.',400);return transaction(pool,async db=>{
 const {rows:[order]}=await db.query('SELECT * FROM public.orders WHERE id=$1 FOR UPDATE',[id]);const {rows:[r]}=await db.query('SELECT * FROM public.customer_order_cancellations WHERE order_id=$1 FOR UPDATE',[id]);if(!order||!r)fail('Cancellation not found.',404);
 if(r.stage==='COMPLETED')return summary(r);
 const amount=Number(r.amount_cents);if(r.stage!=='STOCK_CONFIRMED'||!r.stock_sale_id||r.stock_void_reference!==`CUSTOMER-CANCEL:${r.order_number}`)fail('Stock reversal must be confirmed first.');
 if(!Number.isSafeInteger(amount)||amount<=0||order.order_number!==r.order_number||Number(order.revision_number)!==Number(r.order_revision)||order.payment_status!=='Paid'||!['Paid','Ready for Collection'].includes(order.order_status)||order.stock_sync_status!=='PROCESSED'||money(order.total_amount)!==amount||[order.amount_refunded,order.amount_credited].some(v=>money(v??0)!==0))fail('Order or payment changed; manual reconciliation required.');
 const financial=cancellationAmounts(order,r.disposition);

 if(financial.totalCents!==amount)
    fail('Cancellation value changed; reconciliation required.');

 let reference;

 if(r.disposition==='REFUND'){
    reference=validateRefund(financial,input)
      ||`CUSTOMER-CANCEL-RESTORE:${r.order_number}`;
 }else if(r.disposition==='CREDIT'){
    reference=financial.issueCreditCents>0
      ?`CUSTOMER-CANCEL-CREDIT:${r.order_number}`
      :`CUSTOMER-CANCEL-RESTORE:${r.order_number}`;
 }else{
    fail('Invalid settlement method.');
 }

 if(financial.restoreCreditCents>0){
    await restoreAppliedCredit(db,order,r.reason);
 }

 if(financial.issueCreditCents>0){
    const account=await creditAccount(db,order);

    await db.query(
      "INSERT INTO public.customer_credit_transactions(credit_account_id,order_id,transaction_type,amount,reference,reason,recorded_by) VALUES($1,$2,'ISSUED',$3,$4,$5,'Admin')",
      [
        account,
        id,
        (financial.issueCreditCents/100).toFixed(2),
        reference,
        r.reason
      ]
    );
 }
 // The transaction-scoped setting authorizes only this final update in the migration guard.
 await db.query("SELECT set_config('tsm.cancellation_finalize',$1,true)",[id]);
 await db.query("UPDATE public.orders SET order_status='Cancelled',payment_status='Cancelled',amount_paid=$2,amount_refunded=$3,amount_credited=$4,stock_sync_status='VOIDED',stock_sync_notes=$5,updated_at=now() WHERE id=$1",[id,(financial.cashPaidCents/100).toFixed(2),(financial.externalRefundCents/100).toFixed(2),(financial.issueCreditCents/100).toFixed(2),r.stock_void_reference]);
 const {rows:[saved]}=await db.query("UPDATE public.customer_order_cancellations SET stage='COMPLETED',settlement_reference=$2,updated_at=now() WHERE order_id=$1 RETURNING *",[id,reference]);return summary(saved);
 });}
async function creditHistory(pool,id){id=orderId(id);const {rows:[order]}=await pool.query('SELECT customer_email,customer_phone FROM public.orders WHERE id=$1',[id]);if(!order)fail('Order not found.',404);const email=String(order.customer_email||'').trim().toLowerCase(),phone=String(order.customer_phone||'').trim();if(!email||!phone)return {balance:'0.00',transactions:[],identityComplete:false};const {rows:accounts}=await pool.query('SELECT id,customer_email,customer_phone FROM public.customer_credit_accounts WHERE lower(btrim(customer_email))=$1 OR btrim(customer_phone)=$2',[email,phone]);if(accounts.length>1||accounts.some(a=>String(a.customer_email||'').trim().toLowerCase()!==email||String(a.customer_phone||'').trim()!==phone))fail('Customer credit identity requires review.');if(!accounts.length)return {balance:'0.00',transactions:[],identityComplete:true};const {rows:[balance]}=await pool.query("SELECT COALESCE(sum(CASE WHEN transaction_type IN ('ISSUED','REVERSED_APPLICATION') THEN amount ELSE -amount END),0)::text AS balance FROM public.customer_credit_transactions WHERE credit_account_id=$1",[accounts[0].id]);const {rows:transactions}=await pool.query('SELECT transaction_type,amount,reference,reason,created_at FROM public.customer_credit_transactions WHERE credit_account_id=$1 ORDER BY id DESC LIMIT 100',[accounts[0].id]);return {balance:balance.balance,transactions,identityComplete:true};}
function register(app,pool,requireAdminAuth,env=process.env){const enabled=()=>env.CUSTOMER_CANCELLATION_EXECUTION_ENABLED==='true';const remote=stockClient(env.STOCK_CONTROL_API_URL,env.CUSTOMER_STOCK_INTEGRATION_SECRET);function route(method,path,write,fn){app[method](`/orders/:id/${path}`,requireAdminAuth,async(req,res)=>{res.set('Cache-Control','no-store');try{if(write){if(!enabled())fail('Cancellation execution is disabled.',503);const {rows:[guard]}=await pool.query("SELECT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgname='guard_customer_order_cancellation' AND tgenabled IN ('O','A')) AS active");if(!guard?.active)fail('Cancellation database guard is not installed.',503);if(path==='cancellation-start'&&(!env.STOCK_CONTROL_API_URL||!env.CUSTOMER_STOCK_INTEGRATION_SECRET))fail('Stock integration is not configured.',503);}return res.json({success:true,...await fn(req)});}catch(e){if(!e.status)console.error('Cancellation operation failed:',e.code||'internal error');return res.status(e.status||503).json({success:false,error:e.status?e.message:'Operation not confirmed. Refresh the cancellation status before retrying.'});}});}
 route('get','cancellation-state',false,req=>state(pool,req.params.id,enabled()));route('post','cancellation-start',true,async req=>({request:await start(pool,req.params.id,req.body,remote)}));route('post','cancellation-settle',true,async req=>({request:await settle(pool,req.params.id,req.body)}));route('get','customer-credit-history',false,req=>creditHistory(pool,req.params.id));}
module.exports={register,state,start,settle,creditHistory};
