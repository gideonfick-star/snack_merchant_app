'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');

const {
 executionEnabled,
 databaseReady,
 applyAndSync
}=require('../snack_merchant_backend/customer-credit-routes');

function poolFor(order){
 return {
  query:async()=>({rows:[order]})
 };
}

function fakeEngine(result){
 return {
  apply:async()=>result
 };
}

test('credit execution defaults to disabled',()=>{
 assert.equal(executionEnabled({}),false);
});

test('credit requires both activation switches',()=>{
 assert.equal(executionEnabled({
  CUSTOMER_CREDIT_APPLICATION_ENABLED:'true'
 }),false);
});

test('both switches must be explicitly enabled',()=>{
 assert.equal(executionEnabled({
  CUSTOMER_CREDIT_APPLICATION_ENABLED:'true',
  CUSTOMER_CANCELLATION_EXECUTION_ENABLED:'true'
 }),true);
});

test('database safeguards must exist',async()=>{
 const pool=poolFor({
  cancellation_table:true,
  cancellation_guard:false
 });

 assert.equal(await databaseReady(pool),false);
});

test('partial credit does not deduct stock',async()=>{
 let calls=0;

 const result=await applyAndSync(
  poolFor({payment_status:'Unpaid'}),
  '1',{},
  async()=>{calls++;},
  fakeEngine({success:true,fullyCovered:false})
 );

 assert.equal(calls,0);
 assert.equal(result.stockSyncRequired,false);
});

test('fully funded order invokes stock processing',async()=>{
 let calls=0;

 const result=await applyAndSync(
  poolFor({payment_status:'Paid'}),
  '1',{},
  async()=>{
   calls++;
   return {success:true,status:'PROCESSED'};
  },
  fakeEngine({success:true,fullyCovered:true})
 );

 assert.equal(calls,1);
 assert.equal(result.stockSync.success,true);
});

test('already processed stock is not deducted again',async()=>{
 let calls=0;

 const result=await applyAndSync(
  poolFor({
   payment_status:'Paid',
   stock_sync_status:'PROCESSED'
  }),
  '1',{},
  async()=>{calls++;},
  fakeEngine({success:true,alreadyApplied:true})
 );

 assert.equal(calls,0);
 assert.equal(result.stockSync.alreadySynced,true);
});

test('exact retry can recover unfinished stock processing',async()=>{
 let calls=0;

 const result=await applyAndSync(
  poolFor({
   payment_status:'Paid',
   stock_sync_status:'SYNC_FAILED'
  }),
  '1',{},
  async()=>{
   calls++;
   return {success:true,status:'PROCESSED'};
  },
  fakeEngine({success:true,alreadyApplied:true})
 );

 assert.equal(calls,1);
 assert.equal(result.stockSync.success,true);
});

test('stock failure does not misreport financial failure',async()=>{
 const result=await applyAndSync(
  poolFor({payment_status:'Paid'}),
  '1',{},
  async()=>{throw Error('Simulated connection failure');},
  fakeEngine({success:true,fullyCovered:true})
 );

 assert.equal(result.success,true);
 assert.equal(result.stockSync.success,false);
 assert.equal(result.stockSyncRequired,true);
});

test('manual review is not completed stock processing',async()=>{
 const result=await applyAndSync(
  poolFor({payment_status:'Paid'}),
  '1',{},
  async()=>({
   success:true,
   status:'MANUAL_REVIEW',
   requiresReview:true
  }),
  fakeEngine({success:true,fullyCovered:true})
 );

 assert.equal(result.success,true);
 assert.equal(result.stockSyncRequired,true);
});

test('unknown successful response requires stock review',async()=>{
 const result=await applyAndSync(
  poolFor({payment_status:'Paid'}),
  '1',{},
  async()=>({success:true}),
  fakeEngine({success:true,fullyCovered:true})
 );

 assert.equal(result.stockSyncRequired,true);
});

test('supplier fulfilment is an accepted stock outcome',async()=>{
 const result=await applyAndSync(
  poolFor({payment_status:'Paid'}),
  '1',{},
  async()=>({
   success:true,
   status:'SUPPLIER_FULFILMENT'
  }),
  fakeEngine({success:true,fullyCovered:true})
 );

 assert.equal(result.stockSyncRequired,false);
});

test('busy stock engine remains eligible for recovery',async()=>{
 const result=await applyAndSync(
  poolFor({payment_status:'Paid'}),
  '1',{},
  async()=>({
   success:false,
   status:'IN_PROGRESS',
   requiresReview:true
  }),
  fakeEngine({success:true,fullyCovered:true})
 );

 assert.equal(result.stockSyncRequired,true);
});
