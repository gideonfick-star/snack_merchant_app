'use strict';
const crypto=require('node:crypto');
const {gatewayAmountCents,expectedGatewayCents}=require('./customer-credit-payment');
const {paymentAttempt}=require('./customer-payment-attempt');
const gatewayHosts=new Set(['www.payfast.co.za','sandbox.payfast.co.za']);
function httpsUrl(raw){const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash)throw Error('Invalid payment configuration');return u;}
function encode(value){return encodeURIComponent(String(value).trim()).replace(/[!'()*~]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()).replace(/%20/g,'+');}
function buildPaymentUrl(order,env){
 const gateway=httpsUrl(env.PAYFAST_URL),app=httpsUrl(env.APP_URL),backend=httpsUrl(env.BACKEND_URL);
 if(!gatewayHosts.has(gateway.hostname)||gateway.pathname!=='/eng/process'||app.pathname!=='/'||backend.pathname!=='/')throw Error('Invalid payment configuration');
 if(!env.PAYFAST_MERCHANT_ID||!env.PAYFAST_MERCHANT_KEY)throw Error('Missing payment configuration');
 const cents=gatewayAmountCents(order);
 if(!Number.isSafeInteger(cents)||cents<=0||!/^SM-[A-Za-z0-9-]+$|^TEST-RECOVERY-\d+$/.test(order.order_number))throw Error('Invalid saved order');
 const fields={merchant_id:env.PAYFAST_MERCHANT_ID,merchant_key:env.PAYFAST_MERCHANT_KEY,return_url:new URL('/payment-success',app).href,cancel_url:new URL('/payment-cancelled',app).href,notify_url:new URL('/payfast-notify',backend).href,m_payment_id:order.order_number,amount:(cents/100).toFixed(2),item_name:`The Snack Merchant Order ${order.order_number}`};
 const body=Object.entries(fields).map(([k,v])=>`${k}=${encode(v)}`).join('&');
 const pass=String(env.PAYFAST_PASSPHRASE||'').trim();
 const signature=crypto.createHash('md5').update(body+(pass?'&passphrase='+encode(pass):'')).digest('hex');
 return `${gateway.href}?${body}&signature=${signature}`;
}
async function startPayment(pool,secret,env){return paymentAttempt(pool,secret,true,order=>buildPaymentUrl(order,env));}
// Called ONLY after existing merchant/signature/amount/server validation succeeds.
// A second distinct provider transaction for this order needs manual reconciliation.
async function recordVerifiedPayment(pool,order,itn){
 const providerId=String(itn.pf_payment_id||'');
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(providerId))return false;
 const cents=Math.round(Number(itn.amount_gross)*100);
 if(!Number.isSafeInteger(cents)||cents<=0)return false;
 const q=await pool.query(`UPDATE public.customer_payment_attempts SET provider_payment_id = $2
 WHERE order_id = $1 AND amount_cents = $3
 AND (provider_payment_id IS NULL OR provider_payment_id = $2) RETURNING order_id`,[order.id,providerId,cents]);
 return q.rowCount===1;
}
// Keep provider binding and the Paid transition in one database transaction.
// The caller must already have verified the entire ITN with PayFast.
async function recordPaymentReconciliation(db,orderNumber,itn,reason){
 const providerId=String(itn.pf_payment_id||'').trim();
 const amountCents=Math.round(Number(itn.amount_gross)*100);

 if(!/^[A-Za-z0-9_-]{1,100}$/.test(providerId)||
    !Number.isSafeInteger(amountCents)||
    amountCents<=0){
  throw new Error('Invalid verified reconciliation payment');
 }

 await db.query(
  `INSERT INTO public.payfast_payment_reconciliation
   (source_app,order_number,provider_payment_id,amount_cents,reason)
   VALUES('CUSTOMER',$1,$2,$3,$4)
   ON CONFLICT(source_app,order_number,provider_payment_id)
   DO NOTHING`,
  [orderNumber,providerId,amountCents,reason]
 );
}

async function reconcileVerifiedPayment(pool,order,itn,markPaid){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const {rows:[current]}=await client.query('SELECT id, order_number, total_amount, credit_applied, payment_method, payment_status, order_status FROM public.orders WHERE id = $1 FOR UPDATE',[order.id]);
  if(current && (current.order_status==='Cancelled'||current.payment_status==='Cancelled')){
   await recordPaymentReconciliation(
    client,current.order_number,itn,'PAYMENT_AFTER_CANCELLATION'
   );
   await client.query('COMMIT');
   console.error('VERIFIED LATE PAYFAST PAYMENT REQUIRES RECONCILIATION',{
    orderNumber:current.order_number,
    providerPaymentId:String(itn.pf_payment_id||''),
    amount:Number(itn.amount_gross)
   });
   return null;
  }
  if(!current||current.order_number!==order.order_number||current.payment_method!=='PayFast'||expectedGatewayCents(current)!==Math.round(Number(itn.amount_gross)*100)||!await recordVerifiedPayment(client,current,itn)){
   await client.query('ROLLBACK');return null;
  }
  const result=await markPaid(client);
  await client.query('COMMIT');return result;
 }catch(err){try{await client.query('ROLLBACK');}catch{}throw err;}finally{client.release();}
}
module.exports={buildPaymentUrl,startPayment,recordVerifiedPayment,reconcileVerifiedPayment,recordPaymentReconciliation};
