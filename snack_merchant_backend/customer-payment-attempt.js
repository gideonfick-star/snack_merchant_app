'use strict';
const {submissionHash}=require('./customer-order-recovery');
const {gatewayAmountCents}=require('./customer-credit-payment');
function decision(order, attempt) {
  if (!order) return 'NOT_FOUND';
  if (order.payment_status==='Paid') return 'PAID';
  if(order.payment_method!=='PayFast'||order.order_type!=='Delivery')return 'NOT_ELIGIBLE';
  if(order.payment_status!=='Unpaid'||order.order_status!=='Awaiting Payment')return 'REVIEW';
  return attempt?'PENDING':'READY';
}
function result(order,attempt){return {orderNumber:order.order_number,totalAmount:Number(order.total_amount),state:decision(order,attempt)};}
// Lock the order before inspecting or allocating an attempt. No gateway call in this module.
async function paymentAttempt(pool,secret,allocate=false,buildLink){
  const hash=submissionHash(secret);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const {rows:[order]}=await client.query('SELECT id, order_number, order_type, payment_method, order_status, payment_status, total_amount, credit_applied, amount_paid FROM public.orders WHERE checkout_submission_hash = $1 FOR UPDATE',[hash]);
    if(!order){await client.query('COMMIT');return null;}
    const {rows:[attempt]}=await client.query('SELECT order_id FROM public.customer_payment_attempts WHERE order_id = $1',[order.id]);
    let value=result(order,attempt);
    if(allocate&&value.state==='READY'){
      const cents=gatewayAmountCents(order);
      if(!Number.isSafeInteger(cents)||cents<=0)throw new Error('Invalid saved order amount');
      const paymentUrl=buildLink?buildLink(order):undefined;
      await client.query('INSERT INTO public.customer_payment_attempts (order_id, amount_cents) VALUES ($1,$2)',[order.id,cents]);
      value={...value,state:'PENDING',allocated:true,...(paymentUrl?{paymentUrl}:{})};
    }
    await client.query('COMMIT');return value;
  }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}finally{client.release();}
}
module.exports={decision,result,paymentAttempt};
