'use strict';
const {createHash}=require('node:crypto');
const PENDING_METHOD='Pending after stock confirmation';
const EFT_METHODS=['EFT','EFT / Proof of Payment'];
function fail(message,status=409){throw Object.assign(new Error(message),{status});}
function cents(n){const v=Number(n);if(n===null||n===undefined||n===''||!Number.isFinite(v)||v<0||!Number.isSafeInteger(Math.round(v*100))||Math.abs(v*100-Math.round(v*100))>1e-6)fail('An order amount requires review.');return Math.round(v*100);}
function validId(id){if(!/^[1-9]\d{0,17}$/.test(String(id)))fail('Invalid order reference.',400);return String(id);}
function itemsOf(order){const items=order.items;if(!Array.isArray(items)||!items.length||items.length>1000)fail('The saved order items require review.');const ids=new Set();for(const l of items){if(!l||typeof l.id!=='string'||!l.id||ids.has(l.id)||typeof l.code!=='string'||typeof l.name!=='string'||typeof l.size!=='string'||!Number.isSafeInteger(l.qty)||l.qty<1||l.qty>999||cents(l.price)<=0||l.isNovemberSpecial||l.clearanceProductId)fail('The saved order contains a promotional or unsupported product line.');ids.add(l.id);}return items;}
function checkEligible(order){
 if(!order.checkout_submission_hash)fail('Historical or manually entered orders require separate payment reconciliation before editing.');
 if(String(order.order_number).startsWith('SM-CL-')||order.is_clearance)fail('Clearance orders use their original reconciliation workflow.');
 if(order.payment_status!=='Unpaid'||[order.amount_paid,order.amount_refunded,order.amount_credited,order.credit_applied].some(n=>cents(n??0)!==0))fail('Payments, refunds or credits exist on this order. Financial reconciliation is required before editing.');
 if(order.stock_sync_status||order.stock_synced_at||order.amendment_stock_sync_status)fail('Stock Control reconciliation is required before editing this order.');
 const collection=order.order_type==='Collection'&&cents(order.delivery_fee??0)===0&&((order.order_status==='Pending Stock Confirmation'&&order.payment_method===PENDING_METHOD)||(order.order_status==='Collection Approved'&&EFT_METHODS.includes(order.payment_method)));
 const delivery=order.order_type==='Delivery'&&order.order_status==='Awaiting Payment'&&[...EFT_METHODS,'PayFast'].includes(order.payment_method)&&String(order.delivery_address||'').trim()&&cents(order.delivery_fee??0)>0;
 if(!collection&&!delivery)fail('Only active, unpaid collection and delivery orders are editable.');
 const items=itemsOf(order);
 const total=items.reduce((sum,l)=>sum+cents(l.price)*l.qty,0)+cents(order.delivery_fee??0);
 if(total!==cents(order.total_amount))fail('The saved order total does not match the products and delivery charge. Review it before editing.');
 if(!Number.isSafeInteger(order.revision_number)||order.revision_number<0||order.revision_number>=2147483646)fail('The order revision requires review.');
 return items;
}
// Protect against stale edits, including other changes to order or delivery status.
// The checkout submission hash and request hash never enter amendment snapshots.
function snapshot(o){const {checkout_submission_hash,checkout_request_hash,...rest}=o;return rest;}
// Contact details are unchanged by this workflow; keep the commercial audit
// without duplicating contact information or authentication/analytics secrets.
function auditSnapshot(o){return Object.fromEntries(['id','order_number','order_type','items','total_amount','delivery_fee','order_status','payment_status','payment_method','revision_number','amount_paid','amount_refunded','amount_credited','credit_applied','stock_sync_status','stock_synced_at','amendment_stock_sync_status','last_amended_at','updated_at'].map(k=>[k,o[k]??null]));}
function stable(v){if(Array.isArray(v))return v.map(stable);if(v&&typeof v==='object'&&!(v instanceof Date))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));return v;}
function version(o){return createHash('sha256').update(JSON.stringify(stable(snapshot(o)))).digest('hex');}
async function listCatalogue(db){
 const {catalog,supplierWholesalePrices,CUSTOMER_PRODUCT_OPTIONS,calculateSellingPrice}=await import('./customer-catalogue.mjs');
 const {rows}=await db.query('SELECT pricing_key, wholesale_price FROM public.product_pricing');
 const pricing=Object.fromEntries(rows.map(r=>[r.pricing_key,Number(r.wholesale_price)]));
 const result=[];const seen=new Set();
 for(const p of catalog){const config=CUSTOMER_PRODUCT_OPTIONS[p.code];for(const v of p.variants){
  const key=`${p.code}-${v.size}`,cost=Number(pricing[key]??supplierWholesalePrices[key]??Number(v.price||0));
  if(!Number.isFinite(cost)||cost<=0)continue;
  for(const option of config?.options??[null]){
   const id=`${p.code}${option?'-'+option.toLowerCase().replace(/[^a-z0-9]+/g,'-'):''}-${v.size}`;
   if(seen.has(id))fail('Duplicate catalogue product reference.');seen.add(id);
   const name=option?`${p.name.split(' / ')[0].replace(new RegExp(`\\s+${config.options[0]}$`,'i'),'')} — ${option}`:p.name;
   result.push({id,code:p.code,name,category:p.category,desc:p.desc,size:v.size,option,optionLabel:config?.label??null,wholesalePrice:cost,price:calculateSellingPrice(cost)});
  }
 }}return result;
}
async function locked(pool,id,operation){
 const db=await pool.connect();try{
  await db.query('BEGIN');
  const {rows:[order]}=await db.query('SELECT * FROM public.orders WHERE id=$1 FOR UPDATE',[validId(id)]);
  if(!order)fail('Order not found.',404);
  const items=checkEligible(order);
  const attempt=await db.query('SELECT 1 FROM public.customer_payment_attempts WHERE order_id=$1 LIMIT 1',[id]);
  if(attempt.rowCount)fail('A PayFast payment request already exists. Reconcile the payment before editing.');
  const clearance=await db.query('SELECT 1 FROM public.clearance_reservations WHERE order_id=$1 LIMIT 1',[id]);
  if(clearance.rowCount)fail('Clearance orders use their original reconciliation workflow.');
  const credit=await db.query('SELECT 1 FROM public.customer_credit_transactions WHERE order_id=$1 LIMIT 1',[id]);
  if(credit.rowCount)fail('Customer credit transactions exist. Reconcile them before editing.');
  const result=await operation(db,order,items);await db.query('COMMIT');return result;
 }catch(e){try{await db.query('ROLLBACK');}catch{}throw e;}finally{db.release();}
}
async function getEditor(pool,id){return locked(pool,id,async(db,order,items)=>{
 const products=await listCatalogue(db);
 // The Admin interface does not need wholesale costs, secrets or the complete database row.
 return {success:true,version:version(order),revision:order.revision_number,order:{order_number:order.order_number,order_type:order.order_type,total_amount:Number(order.total_amount),delivery_fee:Number(order.delivery_fee??0),items:items.map(({id,code,name,size,qty,price,option})=>({id,code,name,size,qty,price:Number(price),option:option??null}))},products:products.map(({id,code,name,size,price,option})=>({id,code,name,size,price,option}))};
});}
async function revisedItems(db,oldItems,selection){
 if(!Array.isArray(selection)||!selection.length||selection.length>1000)fail('Keep at least one product in the order.',400);
 const old=new Map(oldItems.map(l=>[l.id,l])),current=new Map((await listCatalogue(db)).map(l=>[l.id,l]));
 const seen=new Set();return selection.map(l=>{
  if(!l||typeof l.id!=='string'||seen.has(l.id)||!Number.isSafeInteger(l.qty)||l.qty<1||l.qty>999)fail('Select valid products and quantities from 1 to 999.',400);
  seen.add(l.id);const line=old.get(l.id)??current.get(l.id);if(!line)fail('A selected product is no longer available in the catalogue.');
  // Preserve the agreed original unit price and stock identity on retained lines.
  // New substitutions/additions use current authoritative Customer App pricing.
  const basePrice=cents(line.price);
  let price=basePrice;
  // Explicit Admin-only override; ordinary checkout pricing is unchanged.
  if(l.priceOverride!==undefined){
   if(typeof l.priceOverride!=='number'||typeof l.basePrice!=='number'||cents(l.basePrice)!==basePrice)fail('The original unit price changed. Refresh and review the order.');
   price=cents(l.priceOverride);
   if(price<=0||price>100000000)fail('Enter a positive unit price, with no more than two decimal places.',400);
  }
  return {...line,qty:l.qty,price:price/100};
 });
}
async function saveAmendment(pool,id,body){
 const reason=typeof body?.reason==='string'?body.reason.trim():'';
 if(!reason||reason.length>500)fail('Enter an amendment reason (maximum 500 characters).',400);
 if(body?.confirmedUnpaid!==true)fail('Confirm that no payment has been received and no payment is outstanding through a previously issued link.',400);
 return locked(pool,id,async(db,order,oldItems)=>{
  if(body.version!==version(order))fail('This order changed after you opened the editor. Refresh and reopen it.');
  const items=await revisedItems(db,oldItems,body.items);
  const oldQty=new Map(oldItems.map(l=>[l.id,l]));
  if(items.length===oldItems.length&&items.every(l=>oldQty.get(l.id)?.qty===l.qty&&cents(oldQty.get(l.id).price)===cents(l.price)))fail('Make at least one product, quantity or unit price change before saving.',400);
  const {deliveryQuote}=await import('./customer-catalogue.mjs');
  const quote=deliveryQuote(items,order.order_type);
  if(quote.fee===null||order.order_type==='Delivery'&&quote.grams<=0)fail(quote.error||'The selected packs require a valid delivery weight.');
  const subtotal=items.reduce((n,l)=>n+cents(l.price)*l.qty,0),total=subtotal+cents(quote.fee);
  if(!Number.isSafeInteger(total)||total<=0)fail('Invalid revised order total.');
  if(typeof body.expectedTotal!=='number'||cents(body.expectedTotal)!==total)fail('Product prices or delivery charges changed. Refresh and review the total before saving.');
  const {rows:[updated]}=await db.query(`UPDATE public.orders SET items=$2::jsonb,total_amount=$3,delivery_fee=$4,revision_number=revision_number+1,last_amended_at=now(),updated_at=CURRENT_TIMESTAMP WHERE id=$1 RETURNING *`,[id,JSON.stringify(items),total/100,quote.fee]);
  if(!updated||updated.revision_number!==order.revision_number+1)fail('Order update could not be verified.');
  // Audit and order update commit together. If the existing schema rejects the
  // audit insert, the entire amendment rolls back (no unaudited order change).
  await db.query(`INSERT INTO public.customer_order_amendments (order_id,revision_number,amendment_reason,previous_order,revised_order,previous_total,revised_total,amount_paid,amount_refunded,amended_by) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9,'Admin')`,[id,updated.revision_number,reason,JSON.stringify(auditSnapshot(order)),JSON.stringify(auditSnapshot(updated)),order.total_amount,updated.total_amount,order.amount_paid??null,order.amount_refunded??0]);
  return {success:true,orderNumber:updated.order_number,revision:updated.revision_number,totalAmount:Number(updated.total_amount),deliveryFee:Number(updated.delivery_fee)};
 });
}
async function history(pool,id){
 const {rows}=await pool.query(`SELECT revision_number,amendment_reason,previous_total,revised_total,created_at,amended_by, previous_order->'items' AS previous_items, revised_order->'items' AS revised_items FROM public.customer_order_amendments WHERE order_id=$1 ORDER BY revision_number DESC LIMIT 100`,[validId(id)]);
 const safeLines=items=>Array.isArray(items)?items.map(l=>({name:String(l?.name??''),size:String(l?.size??''),qty:Number(l?.qty),price:Number(l?.price)})):null;
 return {success:true,history:rows.map(({previous_items,revised_items,...h})=>({...h,previous_items:safeLines(previous_items),revised_items:safeLines(revised_items)}))};
}
function register(app,pool,auth){
 const handle=fn=>async(req,res)=>{res.set('Cache-Control','private, no-store');try{return res.json(await fn(req));}catch(e){if(!e.status)console.error('CUSTOMER AMENDMENT ERROR',e.code||e.name);return res.status(e.status||500).json({success:false,error:e.status?e.message:'The amendment could not be confirmed. Refresh the order and amendment history before retrying.'});}};
 app.get('/orders/:id/amendment-editor',auth,handle(req=>getEditor(pool,req.params.id)));
 app.get('/orders/:id/amendments',auth,handle(req=>history(pool,req.params.id)));
 app.post('/orders/:id/amendments',auth,handle(req=>saveAmendment(pool,req.params.id,req.body)));
}
module.exports={register,getEditor,saveAmendment,history,checkEligible,listCatalogue,revisedItems,version};
