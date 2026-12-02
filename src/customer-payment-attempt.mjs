import {secretPattern} from './customer-recovery-client.mjs';
export async function paymentAttemptRequest(base,token,allocate=false,fetcher=globalThis.fetch){
  if(!secretPattern.test(token))throw new Error('Invalid saved order reference.');
  const response=await fetcher(`${base}/orders/${allocate?'fixture-payment-start':'checkout-payment-status'}`,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({checkoutSubmissionToken:token})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.success||!data.status)throw new Error('Payment status could not be confirmed. Check My Orders before paying again.');
  return data.status;
}
export function attemptMessage(status){
  switch(status.state){
    case 'PAID':return 'Payment recorded as paid. Do not pay again.';
    case 'READY':return 'No payment attempt has been recorded. Payment initiation is not yet available in this test stage.';
    case 'PENDING':return 'Payment attempt recorded. Payment is not verified. Do not pay again until the previous attempt is confirmed.';
    default:return 'Payment cannot be safely continued. Contact The Snack Merchant before paying again.';
  }
}
