'use strict';
const {cancellationAmounts}=require('./customer-credit-cancellation');
// CP84DE.2: cancellation preparation only. No external calls or order/ledger writes.
// Intentionally not exposing a write route until the stock and settlement coordinator exists.
function fail(message,status=409){throw Object.assign(new Error(message),{status});}
function idOf(id){if(!/^[1-9]\d{0,17}$/.test(String(id)))fail('Invalid order reference.',400);return String(id);}
function cents(value){if(value===null||value===undefined||value==='')fail('Payment amount requires confirmation.');const n=Number(value),v=Math.round(n*100);if(!Number.isSafeInteger(v)||v<0||Math.abs(n*100-v)>1e-6)fail('Invalid recorded amount.');return v;}
function inspect(order,attempt,clearance){
 if(!order)fail('Order not found.',404);
 if(!order.checkout_submission_hash||clearance||String(order.order_number).startsWith('SM-CL-')||!Array.isArray(order.items)||!order.items.length||order.items.some(x=>!x||x.isNovemberSpecial||x.clearanceProductId))fail('Historical, manual or promotional orders require separate reconciliation.');
 if(order.payment_status!=='Paid'||!['Paid','Ready for Collection'].includes(order.order_status))fail('Only paid orders not yet collected or dispatched are eligible.');
 if(order.stock_sync_status!=='PROCESSED'||order.amendment_stock_sync_status)fail('Stock reconciliation is not confirmed. Review the original sale first.');
 if([order.amount_refunded,order.amount_credited].some(x=>cents(x??0)!==0))fail('Existing refunds or credits require separate reconciliation.');
 const total=cents(order.total_amount);if(!total)fail('Order has no paid value.');
 const recorded=order.amount_paid==null?null:cents(order.amount_paid);
 const financial=cancellationAmounts(order,'REFUND');
 const credit=financial.appliedCreditCents;
 const cash=financial.cashPaidCents;
 const method=String(order.payment_method||'');
 if(cash===0&&credit===total){
  if(attempt)fail('Unexpected payment attempt on a fully credit-funded order.');
 }else if(method==='PayFast'){
  if(!attempt||!String(attempt.provider_payment_id||'').trim()||!Number.isSafeInteger(Number(attempt.amount_cents))||Number(attempt.amount_cents)!==cash)fail('Verified PayFast payment evidence is missing or inconsistent.');
 }else if(!['EFT','EFT / Proof of Payment'].includes(method)||attempt){fail('Payment method or outstanding payment request requires review.');}
 return {orderId:String(order.id),orderNumber:order.order_number,revision:Number(order.revision_number),totalCents:total,recordedPaidCents:recorded,cashPaidCents:cash,appliedCreditCents:credit,paymentMethod:method,providerPaymentId:method==='PayFast'&&cash>0?String(attempt.provider_payment_id):null,requiresPaymentConfirmation:method!=='PayFast',stockStatus:order.stock_sync_status};
}
async function locked(pool,id,fn){const db=await pool.connect();try{await db.query('BEGIN');const {rows:[order]}=await db.query('SELECT * FROM public.orders WHERE id=$1 FOR UPDATE',[idOf(id)]);if(!order)fail('Order not found.',404);const {rows:[attempt]}=await db.query('SELECT amount_cents,provider_payment_id FROM public.customer_payment_attempts WHERE order_id=$1',[id]);const clearance=await db.query('SELECT 1 FROM public.clearance_reservations WHERE order_id=$1 LIMIT 1',[id]);const result=await fn(db,order,attempt,!!clearance.rowCount);await db.query('COMMIT');return result;}catch(e){try{await db.query('ROLLBACK');}catch{}throw e;}finally{db.release();}}
async function preview(pool,id){return locked(pool,id,async(db,order,attempt,clearance)=>{const info=inspect(order,attempt,clearance);const {rows:[request]}=await db.query('SELECT order_id,stage,disposition,amount_cents,reason,created_at FROM public.customer_order_cancellations WHERE order_id=$1',[id]);return {...info,request:request||null,executionEnabled:false};});}
// Future coordinator calls this within the phase-3 workflow. No HTTP mutation in this release.
async function prepare(pool,id,input){
 const reason=typeof input?.reason==='string'?input.reason.trim():'';
 if(!reason||reason.length>1000||!['REFUND','CREDIT'].includes(input?.disposition)||input?.confirmPayment!==true||!Number.isSafeInteger(input?.expectedRevision)||!Number.isSafeInteger(input?.confirmedPaidCents)||input.confirmedPaidCents<=0)fail('Confirm payment, reason, revision and settlement method.',400);
 return locked(pool,id,async(db,order,attempt,clearance)=>{
  const info=inspect(order,attempt,clearance);
  if(!Number.isSafeInteger(info.revision)||info.revision!==input.expectedRevision||info.totalCents!==input.confirmedPaidCents)fail('Order or payment has changed. Refresh before continuing.');
  const {rows:[prior]}=await db.query('SELECT * FROM public.customer_order_cancellations WHERE order_id=$1',[id]);
  if(prior){if(prior.reason!==reason||prior.disposition!==input.disposition||Number(prior.amount_cents)!==info.totalCents||Number(prior.order_revision)!==info.revision)fail('A different cancellation request already exists.');return prior;}
  const {rows:[saved]}=await db.query(`INSERT INTO public.customer_order_cancellations(order_id,order_number,order_revision,amount_cents,payment_method,provider_payment_id,reason,disposition,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'Admin') RETURNING *`,[id,info.orderNumber,info.revision,info.totalCents,info.paymentMethod,info.providerPaymentId,reason,input.disposition]);return saved;
 });
}
function register(app,pool,requireAdminAuth){app.get('/orders/:id/cancellation-preview',requireAdminAuth,async(req,res)=>{res.set('Cache-Control','no-store');try{return res.json({success:true,...await preview(pool,req.params.id)});}catch(e){if(!e.status)console.error('Cancellation preview failed:',e.code||'database error');return res.status(e.status||503).json({success:false,error:e.status?e.message:'Cancellation preparation is unavailable.'});}});}
module.exports={inspect,preview,prepare,register};
