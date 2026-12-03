import {useRef,useState} from 'react';
import './CustomerOrderAmendment.css';

const money=value=>`R${(Number(value)/100).toFixed(2)}`;

async function request(base,id,path,body){
 const response=await fetch(
  `${base}/orders/${encodeURIComponent(id)}/${path}`,
  {
   credentials:'include',
   cache:'no-store',
   ...(body?{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body)
   }:{})
  }
 );

 const data=await response.json().catch(()=>null);

 if(!response.ok||!data?.success){
  throw Error(data?.error||'Operation not confirmed. Refresh before retrying.');
 }

 return data;
}

export default function CustomerCreditApplication({
 order,apiBase,onSaved
}){
 const dialog=useRef(null);
 const busyRef=useRef(false);
 const pendingRequest=useRef(null);
 const recoveryKey=`tsm-credit-request-v1:${order.id}:${order.order_number}`;

 function recoverPending(){
  const raw=sessionStorage.getItem(recoveryKey);

  if(!raw)return null;

  let saved;

  try{
   saved=JSON.parse(raw);
  }catch{
   throw Error('Saved credit request requires reconciliation. Do not apply additional credit.');
  }

  if(
   !saved||
   !/^[a-zA-Z0-9-]{16,80}$/.test(saved.requestId||'')||
   !Number.isSafeInteger(saved.amountCents)||
   saved.amountCents<=0||
   !Number.isSafeInteger(saved.expectedRevision)||
   !Number.isSafeInteger(saved.expectedOutstandingCents)||
   typeof saved.reason!=='string'||
   saved.confirmed!==true
  ){
   throw Error('Saved credit request is invalid. Reconcile the order before applying more credit.');
  }

  return saved;
 }

 function savePending(body){
  sessionStorage.setItem(
   recoveryKey,
   JSON.stringify(body)
  );

  pendingRequest.current=body;
 }

 function clearPending(){
  sessionStorage.removeItem(recoveryKey);
  pendingRequest.current=null;
 }

 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [data,setData]=useState(null);
 const [amount,setAmount]=useState('');
 const [reason,setReason]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [recovering,setRecovering]=useState(false);
 const [recoveryBlocked,setRecoveryBlocked]=useState(false);

 const eligible=
  !!order.checkout_submission_hash&&
  order.payment_status==='Unpaid'&&
  ['Collection Approved','Awaiting Payment'].includes(order.order_status)&&
  !order.is_clearance;

 async function run(fn){
  if(busyRef.current)return;

  busyRef.current=true;
  setBusy(true);
  setError('');

  try{
   await fn();
  }catch(e){
   setError(e.message||'Operation not confirmed.');
  }finally{
   busyRef.current=false;
   setBusy(false);
  }
 }

 async function refresh(){
  const next=await request(
   apiBase,order.id,'credit-application-preview'
  );

  setData(next);
  setAmount(
   (next.maximumApplicationCents/100).toFixed(2)
  );
  setConfirmed(false);
 }

 function open(){
  if(busyRef.current)return;

  setData(null);
  setError('');
  setNotice('');
  setReason('');
  setConfirmed(false);
  setAmount('');
  pendingRequest.current=null;
  setRecovering(false);
  setRecoveryBlocked(false);

  dialog.current.showModal();

  run(async()=>{
   let saved;

   try{
    saved=recoverPending();
   }catch(error){
    setRecoveryBlocked(true);
    throw error;
   }

   if(saved){
    pendingRequest.current=saved;
    setRecovering(true);
    setAmount((saved.amountCents/100).toFixed(2));
    setReason(saved.reason);
    setConfirmed(true);

    setNotice(
     'An earlier credit application was interrupted. Retry the original request to confirm its outcome. Do not submit a new application.'
    );

    return;
   }

   await refresh();
  });
 }

 function close(){
  if(!busyRef.current)dialog.current.close();
 }

 const requested=Math.round(Number(amount)*100);

 const validAmount=
  /^\d+(?:\.\d{1,2})?$/.test(amount)&&
  Number.isSafeInteger(requested)&&
  requested>0&&
  requested<=(data?.maximumApplicationCents??0);

 function apply(){
  if(recoveryBlocked)return;

  if(
   !pendingRequest.current&&
   (!data?.executionEnabled||!validAmount||!confirmed)
  )return;

  run(async()=>{
   const body=pendingRequest.current??{
    requestId:crypto.randomUUID(),
    amountCents:requested,
    expectedRevision:data.revision,
    expectedOutstandingCents:data.outstandingCents,
    reason:reason.trim(),
    confirmed:true
   };

   savePending(body);
   setRecovering(true);

   const result=await request(
    apiBase,order.id,'credit-application',body
   );

   clearPending();
   setRecovering(false);

   setNotice(
    result.stockSyncRequired
     ?'Customer credit recorded. Stock processing is outstanding. Refresh the order and use the stock synchronization recovery workflow.'
     :result.alreadyApplied
      ?'The original credit application was already recorded. No duplicate credit deduction was made.'
      :'Customer credit application recorded successfully.'
   );

   setData(null);
   setConfirmed(false);

   await onSaved?.();
  });
 }

 let savedRequestExists=false;

 try{
  savedRequestExists=!!sessionStorage.getItem(recoveryKey);
 }catch{
  // Ordinary application execution will fail closed
  // if browser recovery storage is unavailable.
 }

 if(!eligible&&!savedRequestExists&&!recovering)return null;

 return <div className="tsm-amend-actions">

  <button
   type="button"
   className="copy-confirmation-btn"
   onClick={open}
  >
   {savedRequestExists||recovering
    ?'Recover Credit Application'
    :'Apply Customer Credit'}
  </button>

  <dialog
   ref={dialog}
   className="tsm-amend-dialog"
   aria-label="Apply Customer Credit"
   onCancel={e=>{e.preventDefault();close();}}
  >

   <div className="tsm-amend-heading">
    <div>
     <h2>Apply Customer Credit</h2>
     <p>{order.order_number}</p>
    </div>

    <button
     type="button"
     onClick={close}
     disabled={busy}
     aria-label="Close"
    >
     Close
    </button>
   </div>

   {error&&<p role="alert" style={{color:'#ff9b9b'}}>
    {error}
   </p>}

   {notice&&<p role="status">{notice}</p>}
   {busy&&<p role="status">Checking customer credit...</p>}

   {recovering&&pendingRequest.current&&<>
    <h3>Interrupted credit application</h3>

    <p>
     Original credit amount:
     <strong> {money(pendingRequest.current.amountCents)}</strong>
    </p>

    <p>
     Reason: {pendingRequest.current.reason}
    </p>

    <p>
     The original transaction reference will be reused.
     Do not create another credit application until
     the original outcome is confirmed.
    </p>

    <button
     type="button"
     className="copy-confirmation-btn"
     disabled={busy||recoveryBlocked}
     onClick={apply}
    >
     {busy?'Checking original request...':'Recover Original Credit Application'}
    </button>
   </>}

   {data&&!recovering&&!recoveryBlocked&&<>

    <h3>
     Available credit: {money(data.availableCreditCents)}
    </h3>

    <p>
     Original order value:
     <strong> {money(data.totalCents)}</strong>
    </p>

    <p>
     Credit already applied:
     <strong> {money(data.appliedCents)}</strong>
    </p>

    <p>
     Outstanding order balance:
     <strong> {money(data.outstandingCents)}</strong>
    </p>

    {data.maximumApplicationCents>0?<>

     <label>
      Credit amount to apply (R) *
      <input
       type="number"
       min="0.01"
       step="0.01"
       max={data.maximumApplicationCents/100}
       value={amount}
       disabled={busy||!!pendingRequest.current}
       onChange={e=>{
        setAmount(e.target.value);
        setConfirmed(false);
       }}
      />
     </label>

     <button
      type="button"
      className="copy-confirmation-btn"
      disabled={busy||!!pendingRequest.current}
      onClick={()=>{
       setAmount(
        (data.maximumApplicationCents/100).toFixed(2)
       );
       setConfirmed(false);
      }}
     >
      Apply maximum available credit
     </button>

     {validAmount&&<div style={{
      border:'1px solid #d4af37',
      borderRadius:8,
      padding:12,
      margin:'12px 0'
     }}>

      <p>
       Credit to apply:
       <strong> {money(requested)}</strong>
      </p>

      <h3>
       Remaining payment:
       {money(data.outstandingCents-requested)}
      </h3>

      <p>
       Unused customer credit:
       {money(data.availableCreditCents-requested)}
      </p>

      {requested===data.outstandingCents&&
       <p>This order will be fully funded by customer credit.</p>
      }

     </div>}

     <label>
      Reason *
      <textarea
       maxLength={500}
       value={reason}
       disabled={busy||!!pendingRequest.current}
       onChange={e=>{
        setReason(e.target.value);
        setConfirmed(false);
       }}
      />
     </label>

     <label className="tsm-amend-check">
      <input
       type="checkbox"
       checked={confirmed}
       disabled={busy||!!pendingRequest.current}
       onChange={e=>setConfirmed(e.target.checked)}
      />
      I authorize applying the stated customer credit to this order.
     </label>

     <button
      type="button"
      className="copy-confirmation-btn"
      disabled={
       busy||
       !data.executionEnabled||
       !validAmount||
       !reason.trim()||
       !confirmed
      }
      onClick={apply}
     >
      {busy?'Processing...':'Confirm Credit Application'}
     </button>

    </>:<p>No customer credit is available for this order.</p>}

    {!data.executionEnabled&&
     <p>Credit execution is disabled pending operational acceptance.</p>
    }

   </>}

   <div style={{display:'flex',gap:8,marginTop:16}}>

    <button
     type="button"
     disabled={busy||recovering||recoveryBlocked||!!pendingRequest.current}
     onClick={()=>run(refresh)}
    >
     Refresh
    </button>

    <button
     type="button"
     disabled={busy}
     onClick={close}
    >
     Close
    </button>

   </div>

  </dialog>
 </div>;
}