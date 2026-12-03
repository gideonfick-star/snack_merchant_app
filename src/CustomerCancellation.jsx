import {useRef,useState} from 'react';
import './CustomerOrderAmendment.css';
const money=c=>`R${(Number(c)/100).toFixed(2)}`;
async function request(base,id,path,body){const response=await fetch(`${base}/orders/${encodeURIComponent(id)}/${path}`,{credentials:'include',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const data=await response.json().catch(()=>null);if(!response.ok||!data?.success)throw Error(data?.error||'Operation not confirmed. Refresh status before retrying.');return data;}
export default function CustomerCancellation({order,apiBase,onSaved}){
 const dialog=useRef(null),busyRef=useRef(false);const [mode,setMode]=useState('cancel'),[data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[reason,setReason]=useState(''),[disposition,setDisposition]=useState('CREDIT'),[paid,setPaid]=useState(false),[unfulfilled,setUnfulfilled]=useState(false),[settled,setSettled]=useState(false),[refundRef,setRefundRef]=useState('');
 const eligible=!!order.checkout_submission_hash&&order.payment_status==='Paid'&&['Paid','Ready for Collection'].includes(order.order_status)&&order.stock_sync_status==='PROCESSED'&&!order.is_clearance;
 const historical=order.stock_sync_status==='VOIDED'&&order.order_status==='Cancelled';
 async function run(fn){if(busyRef.current)return;busyRef.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(e.message||'Operation not confirmed. Refresh status before retrying.');}finally{busyRef.current=false;setBusy(false);}}
 async function refresh(){const next=await request(apiBase,order.id,mode==='credit'?'customer-credit-history':'cancellation-state');setData(next);if(next.request){setReason(next.request.reason);setDisposition(next.request.disposition);}return next;}
 function open(next){if(busyRef.current)return;setMode(next);setData(null);setReason('');setDisposition('CREDIT');setPaid(false);setUnfulfilled(false);setSettled(false);setRefundRef('');dialog.current.showModal();run(async()=>{const result=await request(apiBase,order.id,next==='credit'?'customer-credit-history':'cancellation-state');setData(result);if(result.request){setReason(result.request.reason);setDisposition(result.request.disposition);}});}
 const r=data?.request,amount=r?.amountCents??data?.totalCents;
 const cash=data?.cashPaidCents;
 const credit=data?.appliedCreditCents;
 const financialReady=Number.isSafeInteger(cash)&&cash>=0&&Number.isSafeInteger(credit)&&credit>=0&&cash+credit===amount;
 function begin(){run(async()=>{const result=await request(apiBase,order.id,'cancellation-start',{reason:r?.reason??reason,disposition:r?.disposition??disposition,expectedRevision:r?.revision??data.revision,confirmedPaidCents:amount,confirmPayment:paid,confirmNotFulfilled:unfulfilled});setData(d=>({...d,request:result.request}));setSettled(false);await onSaved?.();});}
 function finish(){run(async()=>{const result=await request(apiBase,order.id,'cancellation-settle',{confirmSettlement:settled,refundAlreadyMade:settled&&cash>0,refundReference:refundRef,confirmedRefundCents:cash});setData(d=>({...d,request:result.request}));await onSaved?.();});}
 const close=()=>{if(!busyRef.current)dialog.current.close();};
 return <div className="tsm-amend-actions">{(eligible||historical)&&<button type="button" className="copy-confirmation-btn" onClick={()=>open('cancel')}>{historical?'Cancellation Record':'Cancel Paid Order'}</button>}<button type="button" className="copy-confirmation-btn" onClick={()=>open('credit')}>Customer Credit</button>
 <dialog ref={dialog} className="tsm-amend-dialog" aria-label="Customer cancellation and credit" onCancel={e=>{e.preventDefault();close();}}><div className="tsm-amend-heading"><div><h2>{mode==='credit'?'Customer Credit':'Cancel Paid Order'}</h2><p>{order.order_number}</p></div><button type="button" onClick={close} disabled={busy} aria-label="Close">×</button></div>
 {error&&<p role="alert" style={{color:'#ff9b9b'}}>{error}</p>}{busy&&<p role="status">Checking transaction status…</p>}
 {mode==='credit'&&data&&<><h3>Available credit: R{Number(data.balance).toFixed(2)}</h3>{!data.identityComplete&&<p>Both email and phone are required to identify the credit account.</p>}<p>Latest transactions (up to 100)</p>{data.transactions.map(t=><div key={t.reference} style={{borderBottom:'1px solid #79662b',padding:'8px 0'}}><strong>{t.transaction_type} — R{Number(t.amount).toFixed(2)}</strong><div>{t.reference}</div><div>{t.reason}</div></div>)}{!data.transactions.length&&<p>No credit transactions.</p>}</>}
 {mode==='cancel'&&data&&<><h3>Original order value: {money(amount)}</h3>
 {financialReady?<>
 <p>Actual cash received: <strong>{money(cash)}</strong></p>
 <p>Customer credit applied: <strong>{money(credit)}</strong></p>
 </>:<p role="alert">Payment breakdown requires reconciliation. Cancellation cannot proceed.</p>}<p>Cancellation status: {r?.stage??'Not started'}</p>{!data.executionEnabled&&<p>Cancellation execution is disabled. No stock or payment changes can be made.</p>}
 {(!r||['PREPARED','STOCK_PENDING'].includes(r.stage))&&<><label>Cancellation reason *<textarea value={r?.reason??reason} disabled={busy||!!r} maxLength={1000} onChange={e=>setReason(e.target.value)}/></label><label>Settlement method<select value={r?.disposition??disposition} disabled={busy||!!r} onChange={e=>setDisposition(e.target.value)}><option value="CREDIT">Issue customer credit</option><option value="REFUND">Record actual refund</option></select></label><label className="tsm-amend-check"><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)} disabled={busy}/>I confirm the original cash and customer credit payment amounts.</label><label className="tsm-amend-check"><input type="checkbox" checked={unfulfilled} onChange={e=>setUnfulfilled(e.target.checked)} disabled={busy}/>Goods have not been collected or dispatched, and supplier fulfilment has been stopped.</label><p>Starting cancellation locks this order. Stock restoration must be confirmed before settlement.</p><button type="button" className="copy-confirmation-btn" disabled={busy||!financialReady||!data.executionEnabled||!paid||!unfulfilled||!(r?.reason??reason).trim()} onClick={begin}>{r?'Retry stock reconciliation':'Start cancellation and restore stock'}</button></>}
 {r?.stage==='STOCK_CONFIRMED'&&financialReady&&<>
  <p>Stock reversal confirmed: {r.stockReference}</p>

  {credit>0&&
   <p>Customer credit to restore:
    <strong> {money(credit)}</strong>
   </p>
  }

  {r.disposition==='REFUND'&&cash>0&&<>
   <p>Actual external refund required:
    <strong> {money(cash)}</strong>
   </p>
   <p>Refund externally using your bank or payment provider.
    Check whether it has already been completed.
    This application does not transfer money.
   </p>
   <label>Actual refund reference *
    <input
     value={refundRef}
     onChange={e=>setRefundRef(e.target.value)}
     maxLength={200}
     disabled={busy}
    />
   </label>
  </>}

  {r.disposition==='REFUND'&&cash===0&&
   <p>No external cash refund is required.</p>
  }

  {r.disposition==='CREDIT'&&<>
   <p>Additional customer credit:
    <strong> {money(cash)}</strong>
   </p>
   <p>Total customer credit returned:
    <strong> {money(cash+credit)}</strong>
   </p>
  </>}

  <label className="tsm-amend-check">
   <input
    type="checkbox"
    checked={settled}
    onChange={e=>setSettled(e.target.checked)}
    disabled={busy}
   />
   {r.disposition==='REFUND'&&cash>0
    ?`I confirm the actual cash refund of ${money(cash)} has already been completed and authorize restoration of any applied credit.`
    :'I authorize the customer credit restoration and settlement shown above.'}
  </label>

  <button
   type="button"
   className="copy-confirmation-btn"
   disabled={
    busy||
    !financialReady||
    !data.executionEnabled||
    !settled||
    (r.disposition==='REFUND'&&cash>0&&!refundRef.trim())
   }
   onClick={finish}
  >
   Complete cancellation
  </button>
 </>}
 {r?.stage==='COMPLETED'&&<><p>Cancellation completed. Original order and payment history retained.</p><p>{r.settlementReference}</p></>}{r?.stage==='REVIEW_REQUIRED'&&<p>Manual reconciliation required. Do not refund or reverse again.</p>}</>}
 <div style={{display:'flex',gap:8,marginTop:16}}><button type="button" disabled={busy} onClick={()=>run(refresh)}>Refresh status</button><button type="button" disabled={busy} onClick={close}>Close</button></div></dialog></div>;
}
