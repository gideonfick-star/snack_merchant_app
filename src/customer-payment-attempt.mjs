import {secretPattern} from './customer-recovery-client.mjs';
export async function paymentAttemptRequest(base,token,allocate=false,fetcher=globalThis.fetch,isolated=true){
  if(!secretPattern.test(token))throw new Error('Invalid saved order reference.');
  const response=await fetcher(`${base}/orders/${allocate?(isolated?'fixture-payment-start':'checkout-payment-start'):'checkout-payment-status'}`,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({checkoutSubmissionToken:token})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.success||!data.status)throw new Error('Payment status could not be confirmed. Check My Orders before paying again.');
  return data.status;
}
export function attemptMessage(status){
  switch(status.state){
    case 'PAID':return 'Payment recorded as paid. Do not pay again.';
    case 'READY':return 'No payment attempt has been recorded. You may use Continue payment in My Orders.';
    case 'PENDING':return 'Payment attempt recorded. Payment is not verified. Do not pay again until the previous attempt is confirmed.';
    default:return 'Payment cannot be safely continued. Contact The Snack Merchant before paying again.';
  }
}

export function verifiedGatewayUrl(status){
 if(status?.state!=="PENDING"||status.allocated!==true||typeof status.paymentUrl!=="string")return null;
 const url=new URL(status.paymentUrl);
 if(url.protocol!=="https:"||!['www.payfast.co.za','sandbox.payfast.co.za'].includes(url.hostname)||url.port||url.username||url.password||url.pathname!=="/eng/process"||url.hash)throw new Error("Invalid payment destination");
 return url.href;
}
// Use PayFast's documented HTML POST handoff. No checkout secret is sent to PayFast.
export function submitGatewayPayment(status,doc=globalThis.document){
 const href=verifiedGatewayUrl(status);if(!href)return false;
 const url=new URL(href);const form=doc.createElement('form');
 form.method='POST';form.action=url.origin+url.pathname;form.style.display='none';
 for(const [name,value] of url.searchParams){const input=doc.createElement('input');input.type='hidden';input.name=name;input.value=value;form.appendChild(input);}
 doc.body.appendChild(form);form.submit();return true;
}
