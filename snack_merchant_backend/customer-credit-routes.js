'use strict';

const engine=require('./customer-credit-application');

function fail(message,status=409){
 throw Object.assign(new Error(message),{status});
}

function executionEnabled(env){
 return env.CUSTOMER_CREDIT_APPLICATION_ENABLED==='true' &&
        env.CUSTOMER_CANCELLATION_EXECUTION_ENABLED==='true';
}

async function databaseReady(pool){

 const {rows:[row]}=await pool.query(`
  SELECT
   to_regclass('public.customer_order_cancellations') IS NOT NULL
    AS cancellation_table,
   EXISTS(
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='public.orders'::regclass
      AND tgname='guard_customer_order_cancellation'
      AND tgenabled IN ('O','A')
   ) AS cancellation_guard
 `);

 return row?.cancellation_table===true &&
        row?.cancellation_guard===true;
}

async function applyAndSync(
 pool,id,input,syncPaidOrder,creditEngine=engine
){
 // The ledger and financial order update commit
 // before external stock processing.

 const result=await creditEngine.apply(pool,id,input);

 // Always reload the saved order, including exact retries.

 const {rows:[order]}=await pool.query(
  'SELECT * FROM public.orders WHERE id=$1',
  [id]
 );

 if(!order){
  fail('Credit application recorded but order reload failed.');
 }

 if(order.payment_status!=='Paid'){
  return {
   ...result,
   paymentStatus:order.payment_status,
   stockSyncRequired:false
  };
 }

 if(['PROCESSED','SUPPLIER_FULFILMENT']
    .includes(order.stock_sync_status)){
  return {
   ...result,
   paymentStatus:'Paid',
   stockSyncRequired:false,
   stockSync:{
    success:true,
    status:order.stock_sync_status,
    alreadySynced:true
   }
  };
 }

 let stockSync;

 try{
  stockSync=await syncPaidOrder(order);
 }catch(error){
  stockSync={
   success:false,
   requiresReview:true,
   error:'Payment recorded. Stock processing requires reconciliation.'
  };
 }

 return {
  ...result,
  paymentStatus:'Paid',
  stockSyncRequired:
   stockSync?.success!==true||
   stockSync?.requiresReview===true||
   !['PROCESSED','SUPPLIER_FULFILMENT'].includes(stockSync?.status),
  stockSync
 };
}

function register(
 app,pool,requireAdminAuth,syncPaidOrder,env=process.env
){

 function handle(operation){
  return async(req,res)=>{
   res.set('Cache-Control','private, no-store');

   try{
    return res.json(await operation(req));
   }catch(error){
    if(!error.status){
     console.error(
      'Customer credit operation failed:',
      error.code||error.name
     );
    }

    return res.status(error.status||503).json({
     success:false,
     error:error.status
      ?error.message
      :'Credit operation not confirmed. Refresh before retrying.'
    });
   }
  };
 }

 app.get(
  '/orders/:id/credit-application-preview',
  requireAdminAuth,
  handle(async req=>{
   const result=await engine.preview(pool,req.params.id);

   return {
    ...result,
    executionEnabled:
     executionEnabled(env)&&
     typeof syncPaidOrder==='function'&&
     await databaseReady(pool)
   };
  })
 );

 app.post(
  '/orders/:id/credit-application',
  requireAdminAuth,
  handle(async req=>{

   if(!executionEnabled(env)){
    fail('Customer credit execution is disabled.',503);
   }

   if(typeof syncPaidOrder!=='function'){
    fail('Stock integration is not configured.',503);
   }

   if(!await databaseReady(pool)){
    fail('Required database safeguards are not installed.',503);
   }

   return applyAndSync(
    pool,
    req.params.id,
    req.body,
    syncPaidOrder
   );
  })
 );
}

module.exports={
 register,
 executionEnabled,
 databaseReady,
 applyAndSync
};