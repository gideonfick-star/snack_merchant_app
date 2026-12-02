import { useRef, useState } from 'react';
import { deliveryQuote } from './customer-checkout-model.mjs';
import './CustomerOrderAmendment.css';
const money=n=>`R${Number(n).toFixed(2)}`;
async function request(base,id,path,body){
 const response=await fetch(`${base}/orders/${encodeURIComponent(id)}/${path}`,{credentials:'include',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 let data;try{data=await response.json();}catch{throw new Error('The amendment service could not be reached. Refresh the order before retrying.');}
 if(!response.ok||data.success!==true)throw new Error(data.error||'The amendment could not be confirmed. Refresh the order before retrying.');return data;
}
export default function CustomerOrderAmendment({order,apiBase,onSaved}){
 const dialog=useRef(null),generation=useRef(0),inFlight=useRef(false),picker=useRef(null);
 const [mode,setMode]=useState('edit'),[editor,setEditor]=useState(null),[lines,setLines]=useState([]),[history,setHistory]=useState(null);
 const [query,setQuery]=useState(''),[selected,setSelected]=useState(''),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[loading,setLoading]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const [success,setSuccess]=useState(null),[substitute,setSubstitute]=useState(null);
 const close=()=>{if(inFlight.current)return;++generation.current;dialog.current?.close();setEditor(null);setHistory(null);};
 async function open(next){
  const run=++generation.current;
  setMode(next);setEditor(null);setLines([]);setHistory(null);setError('');setSuccess(null);setSubstitute(null);setQuery('');setSelected('');setReason('');setConfirmed(false);setLoading(true);
  if(!dialog.current.open)dialog.current.showModal();
  try{
   const data=await request(apiBase,order.id,next==='edit'?'amendment-editor':'amendments');
   if(run!==generation.current)return;
   if(next==='edit'){
    if(!Array.isArray(data.products)||!Array.isArray(data.order?.items)||!data.version)throw new Error('Invalid editor data. Refresh the order and try again.');
    setEditor(data);setLines(data.order.items.map(l=>({...l})));
   }else{if(!Array.isArray(data.history))throw new Error('Invalid amendment history.');setHistory(data.history);}
  }catch(e){if(run===generation.current)setError(e.message||'Unable to load this order.');}
  finally{if(run===generation.current)setLoading(false);}
 }
 const subtotal=lines.reduce((n,l)=>n+Math.round(Number(l.price)*100)*Number(l.qty||0),0)/100;
 const validPrice=lines.every(l=>l.price!==''&&Number.isFinite(Number(l.price))&&Number(l.price)>0&&Number(l.price)<=1000000&&Math.abs(Number(l.price)*100-Math.round(Number(l.price)*100))<1e-6);
 const validQty=lines.length>0&&lines.every(l=>Number.isSafeInteger(l.qty)&&l.qty>=1&&l.qty<=999);
 const quote=editor&&validQty&&validPrice?deliveryQuote(lines,editor.order.order_type):null;
 const total=quote?.fee==null?null:subtotal+quote.fee;
 const changed=!!editor&&(lines.length!==editor.order.items.length||lines.some(l=>!editor.order.items.some(old=>old.id===l.id&&old.qty===l.qty&&Number(old.price)===Number(l.price))));
 const products=(editor?.products||[]).filter(p=>query.trim().toLowerCase().split(/\s+/).every(word=>`${p.code} ${p.name} ${p.size}`.toLowerCase().includes(word)));
 const chooseReplacement=l=>{setSubstitute(l.id);setSelected('');setQuery('');picker.current?.scrollIntoView({block:'nearest',behavior:'smooth'});};
 const add=()=>{
  const p=editor?.order.items.find(x=>x.id===selected)||editor?.products.find(x=>x.id===selected);if(!p)return;
  if(substitute){
   const original=lines.find(l=>l.id===substitute);if(!original||p.id===original.id)return;
   const existing=lines.find(l=>l.id===p.id),qty=Number(original.qty),combined=qty+(existing?Number(existing.qty):0);
   if(!Number.isSafeInteger(qty)||qty<1||!Number.isSafeInteger(combined)||combined>999){setError('Enter a valid quantity before substituting.');return;}
   setLines(old=>existing?old.filter(l=>l.id!==substitute).map(l=>l.id===p.id?{...l,qty:combined}:l):old.map(l=>l.id===substitute?{...p,qty}:l));
  }else{setLines(old=>old.some(l=>l.id===p.id)?old.map(l=>l.id===p.id?{...l,qty:Math.min(999,Number(l.qty||0)+1)}:l):[...old,{...p,qty:1}]);}
  setSubstitute(null);setSelected('');setQuery('');setError('');
 };
 async function save(){
  if(inFlight.current||!editor||!changed||!validQty||total===null||!confirmed||!reason.trim())return;
  inFlight.current=true;setSaving(true);setError('');
  try{
   const data=await request(apiBase,order.id,'amendments',{version:editor.version,items:lines.map(({id,qty,price})=>{const base=editor.order.items.find(x=>x.id===id)||editor.products.find(x=>x.id===id);return {id,qty,...(Number(price)!==Number(base.price)?{priceOverride:Number(price),basePrice:Number(base.price)}:{})};}),reason,confirmedUnpaid:confirmed,expectedTotal:total});
   if(!Number.isSafeInteger(data.revision)||!Number.isFinite(data.totalAmount))throw new Error('The save response was incomplete. Refresh the order before retrying.');
   // Close only after the server confirms the transaction. The parent refreshes
   // the order card from the authenticated server, not from browser estimates.
   inFlight.current=false;setSaving(false);setSuccess(data);dialog.current?.close();++generation.current;setEditor(null);await onSaved(data);
  }catch(e){setError(e.message||'The amendment could not be confirmed. Refresh the order and its history before retrying.');}
  finally{inFlight.current=false;setSaving(false);}
 }
 const terminal=['Closed','Cancelled','Dispatched','Collected','Delivered','Collected / Dispatched','Payment Failed'].includes(order.order_status);
 return <div className="tsm-amend-actions">
  {!terminal&&!order.is_clearance&&order.payment_status==='Unpaid'&&<button type="button" className="copy-confirmation-btn" onClick={()=>open('edit')}>Edit Order</button>}
  {Number(order.revision_number)>0&&<button type="button" className="copy-confirmation-btn" onClick={()=>open('history')}>Amendment History · Rev {order.revision_number}</button>}
  <dialog ref={dialog} className="tsm-amend-dialog" aria-label={`${mode==='edit'?'Edit order':'Amendment history'} ${order.order_number}`} onCancel={e=>{e.preventDefault();close();}}>
   <div className="tsm-amend-heading"><div><h2>{mode==='edit'?'Edit Order':'Amendment History'}</h2><p>{order.order_number}</p></div><button type="button" aria-label="Close" onClick={close} disabled={saving}>×</button></div>
   {loading&&<p role="status">Loading order details…</p>}
   {error&&<p className="tsm-amend-error" role="alert">{error}</p>}
   {success&&<p role="status">Revision {success.revision} saved.</p>}
   {mode==='history'&&history&&<div className="tsm-amend-history">{history.length?history.map((h,i)=><article key={`${h.revision_number}-${i}`}><strong>Revision {h.revision_number}</strong><span>{new Date(h.created_at).toLocaleString('en-ZA')}</span><p>{h.amendment_reason}</p><p>{money(h.previous_total)} → {money(h.revised_total)}</p>{['previous_items','revised_items'].map(k=>Array.isArray(h[k])&&<details key={k}><summary>{k==='previous_items'?'Before amendment':'After amendment'}</summary>{h[k].map((l,j)=><div className="tsm-amend-history-line" key={j}><span>{l.name} · {l.size} × {l.qty}</span><strong>{money(l.price)} each</strong></div>)}</details>)}</article>):<p>No amendments recorded.</p>}</div>}
   {mode==='edit'&&editor&&<>
    <p className="tsm-amend-help">Change the order as agreed with the customer. Use Substitute to replace an unavailable item. Existing items start at their agreed prices; new items start at current retail prices. You may adjust unit prices as agreed with the customer.</p>
    <div className="tsm-amend-products-heading"><strong>Order products ({lines.length})</strong><button type="button" className="copy-confirmation-btn" disabled={saving} onClick={()=>{setSubstitute(null);setSelected('');setQuery('');picker.current?.scrollIntoView({block:'nearest',behavior:'smooth'});}}>+ Add Product</button></div>
    <div>{lines.map(l=><div key={l.id} className="tsm-amend-product-card"><div className="tsm-amend-product-top"><div><strong>{l.name}</strong><small>{l.size}</small></div><div><button type="button" disabled={saving} onClick={()=>chooseReplacement(l)}>Substitute</button><button type="button" className="tsm-amend-remove" aria-label={`Remove ${l.name} ${l.size}`} disabled={saving} onClick={()=>{setLines(old=>old.filter(x=>x.id!==l.id));if(substitute===l.id)setSubstitute(null);}}>Remove</button></div></div><div className="tsm-amend-product-bottom"><div><small>Quantity</small><div className="tsm-amend-qty"><button type="button" aria-label={`Decrease ${l.name}`} disabled={saving||Number(l.qty)<=1} onClick={()=>setLines(old=>old.map(x=>x.id===l.id?{...x,qty:Math.max(1,Number(x.qty||1)-1)}:x))}>−</button><input aria-label={`Quantity ${l.name} ${l.size}`} type="number" min="1" max="999" step="1" value={l.qty} disabled={saving} onChange={e=>setLines(old=>old.map(x=>x.id===l.id?{...x,qty:e.target.value===''?'':Number(e.target.value)}:x))}/><button type="button" aria-label={`Increase ${l.name}`} disabled={saving||Number(l.qty)>=999} onClick={()=>setLines(old=>old.map(x=>x.id===l.id?{...x,qty:Math.min(999,Number(x.qty||0)+1)}:x))}>+</button></div></div><div><small>Unit price (R)</small><input aria-label={`Unit price ${l.name} ${l.size}`} type="number" min="0.01" max="1000000" step="0.01" value={l.price} disabled={saving} onChange={e=>setLines(old=>old.map(x=>x.id===l.id?{...x,price:e.target.value}:x))}/></div><div><small>Line total</small><strong>{money(Number(l.price)*Number(l.qty||0))}</strong></div></div></div>)}</div>
    {!validPrice&&<p className="tsm-amend-error">Enter a positive unit price with no more than two decimal places for every product.</p>}
    {!lines.length&&<p className="tsm-amend-error">Add at least one product before saving.</p>}
    <fieldset ref={picker} disabled={saving} className="tsm-amend-add"><legend>{substitute?`Substitute ${lines.find(l=>l.id===substitute)?.name||"product"}`:"Add product"}</legend><label>Search product, flavour or pack size<input value={query} onChange={e=>{setQuery(e.target.value);setSelected('');}} placeholder="e.g. cashews peri-peri 100g"/></label><label>Select product<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">{products.length?`Select from ${products.length} matching packs`:'No matching products'}</option>{products.filter(p=>p.id!==substitute).map(p=><option key={p.id} value={p.id}>{p.name} · {p.size} · {money(editor.order.items.find(x=>x.id===p.id)?.price??p.price)}</option>)}</select></label><button type="button" className="copy-confirmation-btn" disabled={!selected||saving} onClick={add}>{substitute?"Apply Substitute":"Add Product"}</button>{substitute&&<button type="button" onClick={()=>{setSubstitute(null);setSelected('');}}>Cancel substitution</button>}</fieldset>
    <div className="tsm-amend-totals"><span>Original total</span><strong>{money(editor.order.total_amount)}</strong><span>Revised products</span><strong>{money(subtotal)}</strong><span>Delivery</span><strong>{quote?.fee==null?'—':money(quote.fee)}</strong><span>Revised total</span><strong>{total===null?'—':money(total)}</strong></div>
    {quote?.error&&<p className="tsm-amend-error">{quote.error}</p>}
    <label className="tsm-amend-reason">Reason for amendment *<textarea rows="3" maxLength={500} placeholder="e.g. Customer agreed to substitute unavailable stock" value={reason} disabled={saving} onChange={e=>setReason(e.target.value)}/></label>
    <label className="tsm-amend-check"><input type="checkbox" checked={confirmed} disabled={saving} onChange={e=>setConfirmed(e.target.checked)}/> I have confirmed with the customer that no payment has been made or is outstanding through a previously issued payment link.</label>
    <p className="tsm-amend-help">The revised order retains its reference. Use Copy Customer Update or Download Invoice on the refreshed order card. Existing payments, credits and already-processed stock cannot be amended in this release.</p>
   </>}
   <div className="tsm-amend-footer"><button type="button" onClick={close} disabled={saving}>{mode==='edit'&&editor?'Cancel':'Close'}</button>{mode==='edit'&&editor&&<button type="button" className="copy-confirmation-btn" disabled={saving||!changed||!validQty||total===null||!reason.trim()||!confirmed} onClick={save}>{saving?'Saving…':'Save Amendment'}</button>}</div>
  </dialog>
 </div>;
}
