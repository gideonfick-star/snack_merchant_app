'use strict';
const {prepare}=require('./customer-cancellation');
function fail(message,status=409){throw Object.assign(new Error(message),{status});}
// Internal service only. No HTTP write route until settlement and order-lock integration are complete.
function stockClient(base,secret,fetcher=fetch){return async(orderNumber,reason)=>{if(!base||!secret)fail('Stock integration not configured.',503);const response=await fetcher(`${base.replace(/\/+$/,'')}/api/customer-order-cancellation/${encodeURIComponent(orderNumber)}/void`,{method:'POST',headers:{'Content-Type':'application/json','x-customer-stock-secret':secret},body:JSON.stringify({reason}),signal:AbortSignal.timeout(30000)});const result=await response.json().catch(()=>null);if(!response.ok||!result?.success||result.sale_number!==orderNumber||result.sale_status!=='VOIDED'||result.reference!==`CUSTOMER-CANCEL:${orderNumber}`||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(result.sale_id))fail('Stock reversal not confirmed. Retry after review.',503);return result;};}
async function reconcileStock(pool,id,input,voidStock){
 const prepared=await prepare(pool,id,input);
 const db=await pool.connect();try{await db.query('BEGIN');const {rows:[order]}=await db.query('SELECT id,order_status,payment_status,revision_number,stock_sync_status FROM public.orders WHERE id=$1 FOR UPDATE',[id]);const {rows:[request]}=await db.query('SELECT * FROM public.customer_order_cancellations WHERE order_id=$1 FOR UPDATE',[id]);if(!order||!request||Number(order.revision_number)!==Number(request.order_revision)||order.payment_status!=='Paid'||!['Paid','Ready for Collection'].includes(order.order_status)||order.stock_sync_status!=='PROCESSED')fail('Order changed; review cancellation.');
 if(['STOCK_CONFIRMED','SETTLEMENT_PENDING','COMPLETED'].includes(request.stage)){await db.query('COMMIT');return request;}
 if(!['PREPARED','STOCK_PENDING'].includes(request.stage)||request.order_number!==prepared.order_number)fail('Cancellation requires review.');
 // A lost response or DB commit can be retried with the same deterministic stock marker.
 const result=await voidStock(request.order_number,request.reason);
 if(result.sale_number!==request.order_number||result.sale_status!=='VOIDED'||result.reference!==`CUSTOMER-CANCEL:${request.order_number}`||!result.sale_id)fail('Stock evidence mismatch.');
 const {rows:[saved]}=await db.query("UPDATE public.customer_order_cancellations SET stage='STOCK_CONFIRMED',stock_sale_id=$2,stock_void_reference=$3,updated_at=now() WHERE order_id=$1 RETURNING *",[id,result.sale_id,result.reference]);await db.query('COMMIT');return saved;
 }catch(e){try{await db.query('ROLLBACK');}catch{}throw e;}finally{db.release();}
}
module.exports={stockClient,reconcileStock};
