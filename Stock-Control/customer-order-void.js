'use strict';
const crypto=require('node:crypto');
const SOURCE='27fcc1b2-d3b8-421b-a70d-2defe3a71f62';
function fault(message,status=409){throw Object.assign(new Error(message),{status});}
function authorized(secret,provided){if(typeof secret!=='string'||!secret||typeof provided!=='string')return false;const a=Buffer.from(secret),b=Buffer.from(provided);return a.length===b.length&&crypto.timingSafeEqual(a,b);}
async function voidCustomerSale(supabase,orderNumber,reason){
 if(!/^SM-[A-Za-z0-9-]{1,120}$/.test(orderNumber)||orderNumber.startsWith('SM-CL-')||typeof reason!=='string'||!reason.trim()||reason.length>1000)fault('Invalid cancellation request.',400);
 const reference=`CUSTOMER-CANCEL:${orderNumber}`;const marker=`${reference} — ${reason.trim()}`;
 async function lookup(){const {data,error}=await supabase.from('sales').select('id,sale_number,sales_source_id,external_reference,sale_status,payment_status,void_reason,voided_by').eq('sale_number',orderNumber).maybeSingle();if(error)fault('Sale lookup unavailable.',503);if(!data||data.sales_source_id!==SOURCE||data.external_reference!==orderNumber||data.sale_number!==orderNumber)fault('Matching Customer App sale not found.');return data;}
 function confirmed(s){if(s.sale_status==='VOIDED'&&s.void_reason===marker&&s.voided_by==='Customer App Admin')return {success:true,sale_id:s.id,sale_number:orderNumber,reference,sale_status:'VOIDED'};return null;}
 const sale=await lookup();const replay=confirmed(sale);if(replay)return replay;
 if(sale.sale_status!=='COMPLETED'||sale.payment_status!=='PAID')fault('Sale requires manual reconciliation.');
 const {data,error}=await supabase.rpc('void_sale',{p_sale_id:sale.id,p_void_reason:marker,p_voided_by:'Customer App Admin'});
 // Read authoritative state even after RPC failure: a lost response or concurrent retry may have succeeded.
 const after=await lookup();const result=confirmed(after);if(result&&after.id===sale.id)return result;
 if(error||!data?.success)fault('Stock void not confirmed. Review original sale before retry.');
 fault('Stock void result could not be verified.',503);
}
function register(app,supabase,secret,enabled=false){app.post('/api/customer-order-cancellation/:orderNumber/void',async(req,res)=>{res.set('Cache-Control','no-store');if(!enabled)return res.status(503).json({success:false,message:'Customer cancellation integration disabled.'});if(!authorized(secret,req.get('x-customer-stock-secret')))return res.status(403).json({success:false,message:'Forbidden'});try{return res.json(await voidCustomerSale(supabase,req.params.orderNumber,req.body?.reason));}catch(e){return res.status(e.status||503).json({success:false,message:e.status?e.message:'Stock reconciliation unavailable.'});}});}
module.exports={register,voidCustomerSale,authorized};
