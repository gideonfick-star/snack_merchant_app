// Checkout recovery stores only an opaque bearer secret and non-personal basket IDs.
export const recoveryKey = fixture => `tsm-checkout-recovery-v1${fixture ? '-fixture' : ''}`;
export const secretPattern = /^[0-9a-f]{64}$/;
export function newSecret(crypto = globalThis.crypto) {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), n=>n.toString(16).padStart(2,'0')).join('');
}
export function basketIdentity(lines) {
  return JSON.stringify(lines.map(l=>[String(l.id),Number(l.qty)]).sort((a,b)=>a[0].localeCompare(b[0])));
}
export function readRecovery(storage,key) {
  const raw=storage.getItem(key); if(!raw)return {active:null,recent:[]};
  const value=JSON.parse(raw);
  const valid=e=>e&&secretPattern.test(e.token)&&typeof e.basket==='string';
  if(!value||!Array.isArray(value.recent)||value.recent.some(e=>!valid(e))||(value.active!==null&&!valid(value.active))) throw new Error('Saved checkout recovery information could not be read. Contact us before trying again.');
  return value;
}
export function beginRecovery(storage,key,basket,crypto) {
  const state=readRecovery(storage,key), identity=basketIdentity(basket);
  if(state.active){if(state.active.basket!==identity)throw new Error('Your previous checkout basket differs. Check the previous order before submitting.');return state.active;}
  const active={token:newSecret(crypto),basket:identity};
  storage.setItem(key,JSON.stringify({...state,active})); // must succeed BEFORE any request
  return active;
}
export function recordRecovery(storage,key,entry,order) {
  const state=readRecovery(storage,key);
  if(state.active?.token!==entry.token)throw new Error('Checkout recovery changed in another tab. Check the previous order.');
  const active={...entry,order:limitedOrder(order)};
  storage.setItem(key,JSON.stringify({...state,active}));
  return active;
}
export function finishRecovery(storage,key,entry) {
  const state=readRecovery(storage,key);
  if(state.active?.token!==entry.token||!state.active.order)throw new Error('Checkout recovery has not been confirmed.');
  const recent=[state.active,...state.recent.filter(r=>r.token!==entry.token)];
  storage.setItem(key,JSON.stringify({active:null,recent}));
  return recent;
}
export function limitedOrder(o) {
  if(!o||!o.order_number||o.id==null||!Number.isFinite(Number(o.total_amount)))throw new Error('Order response could not be verified. Check the previous order.');
  return Object.fromEntries(['id','order_number','order_type','payment_method','order_status','payment_status','total_amount','delivery_fee'].map(k=>[k,o[k]]));
}
export async function recoveryRequest(base,token,payload,fetcher=globalThis.fetch) {
  if(!secretPattern.test(token))throw new Error('Invalid checkout recovery reference.');
  const response=await fetcher(`${base}/orders${payload?'/':'/recover-checkout'}`.replace(/\/$/,''),{
    method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({...payload,checkoutSubmissionToken:token})
  });
  if(!payload&&response.status===404)return null;
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.success)throw new Error(data.error||'Order status is uncertain. Check the previous order before trying again.');
  return limitedOrder(data.order);
}
export function paymentGuidance(order) {
  if(order.payment_status==='Paid')return 'Payment recorded as paid. Do not pay again.';
  if(order.order_status==='Cancelled'||order.payment_status==='Cancelled')return 'Order or payment cancelled. Contact us before paying again.';
  if(order.payment_method==='PayFast')return 'Payment is not verified. Do not pay again until we confirm the previous attempt.';
  if(order.order_status==='Pending Stock Confirmation')return 'Collection request received. Please wait for stock confirmation before paying.';
  return 'Order received. Follow the existing EFT instructions or contact us for assistance.';
}

// Fail closed when the browser cannot provide an exclusive cross-tab lock.
export async function withCheckoutLock(locks,key,work) {
  if(!locks || typeof locks.request !== 'function') throw new Error('Secure checkout is unavailable in this browser. Please use a current browser.');
  return locks.request(key+'-exclusive',{mode:'exclusive',ifAvailable:true},async lock=>{
    if(!lock) throw new Error('Checkout is open in another tab. Finish there or refresh this tab.');
    return work();
  });
}
export function assertRecoverySnapshot(storage,key,expected) {
  if(storage.getItem(key)!==expected) throw new Error('Your checkout changed in another tab. Refresh this page before continuing.');
}
