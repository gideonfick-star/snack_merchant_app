'use strict';
const {buildPaymentUrl}=require('./customer-payfast-gateway');
const {gatewayAmountCents,paymentBreakdown}=require('./customer-credit-payment');
const {cancelUnpaidCreditOrder}=require('./customer-unpaid-credit-reversal');
const pending='Pending after stock confirmation';
function fail(message,status=409){throw Object.assign(new Error(message),{status});}
function cents(value){const n=Number(value);if(!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n*100))||Math.abs(n*100-Math.round(n*100))>1e-6)fail('Invalid saved order amount.');return Math.round(n*100);}
function unpaid(o){return ['Unpaid','Awaiting Payment','Pending Stock Confirmation'].includes(o.payment_status)&&cents(o.amount_paid??0)===0;}
function eligible(o){return unpaid(o)&&['Collection Approved','Awaiting Payment'].includes(o.order_status)&&((o.order_type==='Collection'&&o.order_status==='Collection Approved'&&cents(o.delivery_fee??0)===0)||(o.order_type==='Delivery'&&o.order_status==='Awaiting Payment'&&String(o.delivery_address||'').trim()&&cents(o.delivery_fee??0)>0));}
async function locked(pool,id,operation,allowLegacy=false){const db=await pool.connect();try{await db.query('BEGIN');const {rows:[o]}=await db.query('SELECT * FROM public.orders WHERE id=$1 FOR UPDATE',[id]);if(!o)fail('Order not found.',404);const guard=await db.query('SELECT 1 FROM public.clearance_reservations WHERE order_id=$1 LIMIT 1',[id]);if(guard.rowCount||String(o.order_number).startsWith('SM-CL-')||(!allowLegacy&&!o.checkout_submission_hash))fail('Use the existing historical order workflow.');const result=await operation(db,o);await db.query('COMMIT');return result;}catch(e){try{await db.query('ROLLBACK');}catch{}throw e;}finally{db.release();}}
async function noAttempt(db,id){const q=await db.query('SELECT order_id FROM public.customer_payment_attempts WHERE order_id=$1',[id]);if(q.rowCount)fail('A payment attempt already exists. Reconcile it before changing payment or delivery.');}
async function adminStart(pool,id,env){return locked(pool,id,async(db,o)=>{if(!eligible(o)||!['PayFast','EFT','EFT / Proof of Payment'].includes(o.payment_method))fail('Order is not ready for online payment. Confirm stock and delivery first.');await noAttempt(db,id);const amount=gatewayAmountCents(o);if(!amount)fail('Invalid saved order amount.');const paymentUrl=buildPaymentUrl(o,env);await db.query('INSERT INTO public.customer_payment_attempts (order_id, amount_cents) VALUES ($1,$2)',[id,amount]);await db.query("UPDATE public.orders SET payment_method='PayFast', payment_status='Unpaid', updated_at=CURRENT_TIMESTAMP WHERE id=$1",[id]);return {success:true,orderId:id,orderNumber:o.order_number,totalAmount:amount/100,paymentUrl};});}
async function collectionUpdate(pool,id,next,address){return locked(pool,id,async(db,o)=>{if(o.order_type!=='Collection'||cents(o.credit_applied??0)>0||!unpaid(o)||![pending,'EFT','EFT / Proof of Payment'].includes(o.payment_method))fail('Collection cannot be changed after payment initiation.');await noAttempt(db,id);if(cents(o.delivery_fee??0)!==0)fail('Existing delivery charge requires review.');let fields={type:'Collection',fee:0,total:cents(o.total_amount)/100,address:o.delivery_address,method:pending,status:'Unpaid'};if(next==='Collection Approved'&&['Pending Stock Confirmation','Collection Approved'].includes(o.order_status)){fields.method='EFT / Proof of Payment';}else if(next==='Converted to PUDO Delivery'&&['Pending Stock Confirmation','Collection Approved','Converted to PUDO Delivery'].includes(o.order_status)){/* No charge or payment request before confirmation. */}else if(next==='Awaiting Payment'&&o.order_status==='Converted to PUDO Delivery'){const clean=typeof address==='string'?address.trim():'';if(!clean||clean.length>500)fail('Confirm the customer’s PUDO locker or delivery address first.');const items=typeof o.items==='string'?JSON.parse(o.items):o.items;if(!Array.isArray(items)||!items.length||items.some(l=>!Number.isSafeInteger(l.qty)||l.qty<1||l.qty>999))fail('Saved items require review.');const {deliveryQuote}=await import('./customer-catalogue.mjs');const quote=deliveryQuote(items,'Delivery');if(quote.fee===null||quote.grams<=0)fail(quote.error||'Saved pack weights require review.');const subtotal=items.reduce((sum,l)=>sum+cents(l.price)*l.qty,0);if(subtotal!==cents(o.total_amount))fail('Saved item total does not match the order. Review before payment.');fields={type:'Delivery',fee:quote.fee,total:(subtotal+cents(quote.fee))/100,address:clean,method:'EFT / Proof of Payment',status:'Unpaid'};}else fail('Invalid collection transition.');const {rows:[order]}=await db.query('UPDATE public.orders SET order_type=$2,delivery_fee=$3,total_amount=$4,delivery_address=$5,payment_method=$6,payment_status=$7,order_status=$8,updated_at=CURRENT_TIMESTAMP WHERE id=$1 RETURNING id,order_number,order_status',[id,fields.type,fields.fee,fields.total,fields.address,fields.method,fields.status,next]);return order;});}
// Legacy orders retain their original payment-link compatibility, except terminal,
// partially paid or unconfirmed collection orders. No historical records are rewritten.
function legacyEligible(o){return !!o&&unpaid(o)&&!['Paid','Cancelled','Closed','Ready for Collection','Dispatched','Collected','Delivered','Collected / Dispatched','Payment Failed','Pending Stock Confirmation','Converted to PUDO Delivery'].includes(o.order_status)&&!(o.order_type==='Collection'&&o.order_status!=='Collection Approved'&&o.order_status!=='Awaiting Payment');}
async function confirmEft(pool,id,expected){return locked(pool,id,async(db,o)=>{
 // A stale order card must not confirm EFT against an amended total.
 if(Number(o.revision_number||0)>0 && (!Number.isSafeInteger(expected?.revision)||expected.revision!==o.revision_number||typeof expected.total!=='number'||cents(expected.total)!==cents(o.total_amount)))fail('This order has been amended. Refresh it and confirm the revised amount before marking it Paid.');
 if(cents(o.credit_applied??0)>0)fail('Use the credit-aware Admin payment confirmation workflow.');if(!eligible(o)||!String(o.payment_method||'').startsWith('EFT'))fail('Confirm stock, delivery and EFT payment first. PayFast requires verified notification.');
 await noAttempt(db,id);
 const {rows:[order]}=await db.query("UPDATE public.orders SET payment_status='Paid',order_status='Paid',updated_at=CURRENT_TIMESTAMP WHERE id=$1 RETURNING *",[id]);return order;
});}
// Manual confirmation is an authenticated Admin action, not a gateway callback.
// Keep the saved payment attempt intact: it is evidence of a previously issued link.
async function confirmManualPayment(pool,id,expected){return locked(pool,id,async(db,o)=>{
 if(['Cancelled','Closed','Dispatched','Collected','Delivered','Collected / Dispatched'].includes(o.order_status))fail('This order is closed, cancelled or fulfilled.');
 if(Number(o.revision_number||0)>0 && (!Number.isSafeInteger(expected?.revision)||expected.revision!==o.revision_number||typeof expected.total!=='number'||cents(expected.total)!==cents(o.total_amount)))fail('This order has been amended. Refresh it and confirm the revised amount before marking it Paid.');
 const total=cents(o.total_amount);
 if(!total||[o.amount_refunded,o.amount_credited].some(x=>cents(x??0)>0))fail('Existing credits or refunds require reconciliation.');
 const breakdown=paymentBreakdown(o);
 if(breakdown.creditCents>0){
  if(!eligible(o))fail('Credit-funded order is not eligible for manual payment confirmation.');
  if(expected?.revision!==Number(o.revision_number)||typeof expected?.total!=='number'||cents(expected.total)!==total)fail('Order value or revision changed. Refresh before confirming payment.');
  if(breakdown.recordedCashCents!==0)fail('An existing cash payment requires reconciliation.');
  if(breakdown.cashRequiredCents<=0)fail('Use the fully credit-funded order completion workflow.');
  if(expected?.confirmedOutstandingCents!==breakdown.outstandingCents||expected?.confirmedCreditCents!==breakdown.creditCents)fail('Confirm the outstanding cash payment and applied credit before marking this order Paid.');
 }
 if(o.payment_status==='Cancelled')fail('Cancelled payment requires reconciliation.');
 // Collection orders initially use a placeholder, not a payment method.
 // A manual confirmation defaults that placeholder to the existing EFT workflow.
 const method=String(o.payment_method||'').trim();
 const actualMethod=method==='PayFast'?'PayFast':method.startsWith('EFT')?method:'EFT / Proof of Payment';
 const {rows:[order]}=await db.query("UPDATE public.orders SET payment_status='Paid',order_status='Paid',payment_method=$2,amount_paid=$3,updated_at=CURRENT_TIMESTAMP WHERE id=$1 RETURNING *",[id,actualMethod,breakdown.cashRequiredCents/100]);
 return order;
},true);}
async function adminStatus(pool,id,next,confirmation={}){return locked(pool,id,async(db,o)=>{
 // Ordinary fulfilment statuses do not verify or change payment status.
 // Paid must use the manual confirmation handler. Cancellation remains separate.
 if(next==='Paid')fail('Use the Admin payment confirmation workflow.');

 if(cents(o.credit_applied??0)>0&&o.payment_status!=='Paid'){

  if(next!=='Cancelled'){
   fail('Complete payment or cancel and restore the applied customer credit first.');
  }

  if(
   process.env.CUSTOMER_CREDIT_APPLICATION_ENABLED!=='true'||
   process.env.CUSTOMER_CANCELLATION_EXECUTION_ENABLED!=='true'
  ){
   fail('Customer credit reversal is disabled.',503);
  }

  return cancelUnpaidCreditOrder(db,o);
 }
 if(o.order_status==='Cancelled'&&next!=='Cancelled')fail('Cancelled orders cannot be reopened.');
 if(next==='Cancelled'){
  if(o.order_status==='Cancelled' && o.payment_status==='Cancelled'){
   return {
    id:o.id,
    order_number:o.order_number,
    order_status:'Cancelled',
    payment_status:'Cancelled'
   };
  }

  if(!unpaid(o) ||
     cents(o.credit_applied??0)>0 ||
     cents(o.amount_refunded??0)>0 ||
     cents(o.amount_credited??0)>0 ||
     ['Paid','Ready for Collection','Dispatched','Collected','Delivered','Collected / Dispatched','Closed'].includes(o.order_status)){
   fail('Paid, credited or fulfilled orders require the existing reconciliation workflow.');
  }

  if(o.stock_sync_status==='PROCESSED'){
   fail('Stock has already been processed. Use the existing reconciliation workflow.');
  }

  if(confirmation.confirmUnpaidCancellation!==true){
   fail('Confirm that no payment has been received before cancelling.');
  }

  if(confirmation.expectedRevision!==Number(o.revision_number||0) ||
     confirmation.expectedTotalCents!==cents(o.total_amount)){
   fail('Order details changed. Refresh the order before cancelling.');
  }

  const {rows:[attempt]}=await db.query(
   'SELECT provider_payment_id FROM public.customer_payment_attempts WHERE order_id=$1',
   [id]
  );

  if(attempt && attempt.provider_payment_id){
   fail('A verified PayFast payment exists. Reconciliation is required.');
  }

  const {rows:[saved]}=await db.query(
   "UPDATE public.orders SET order_status='Cancelled',payment_status='Cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=$1 RETURNING id,order_number,order_status,payment_status",
   [id]
  );

  return saved;
 }
 const {rows:[order]}=await db.query('UPDATE public.orders SET order_status=$2,updated_at=CURRENT_TIMESTAMP WHERE id=$1 RETURNING id,order_number,order_status',[id,next]);return order;
});}
module.exports={adminStart,collectionUpdate,legacyEligible,confirmEft,confirmManualPayment,adminStatus};
