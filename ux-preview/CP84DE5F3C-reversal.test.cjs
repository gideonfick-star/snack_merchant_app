'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');

const {
 checkReversal,
 cancelUnpaidCreditOrder
}=require('../snack_merchant_backend/customer-unpaid-credit-reversal');

function order(changes={}){
 return {
  id:1,
  order_number:'SM-1234567890',
  checkout_submission_hash:'isolated-test',
  order_type:'Collection',
  order_status:'Collection Approved',
  payment_status:'Unpaid',
  payment_method:'EFT',
  customer_email:'test@example.invalid',
  customer_phone:'0000000000',
  total_amount:'425.00',
  delivery_fee:'0.00',
  credit_applied:'350.00',
  amount_paid:null,
  amount_refunded:0,
  amount_credited:0,
  items:[{id:'test',qty:1,price:425}],
  ...changes
 };
}

test('unpaid replacement order has R350 credit to restore',()=>{
 const result=checkReversal(order());

 assert.equal(result.appliedCents,35000);
 assert.equal(result.outstandingCents,7500);
});

test('paid order requires paid cancellation workflow',()=>{
 assert.throws(()=>checkReversal(
  order({payment_status:'Paid'})
 ));
});

test('existing cash payment blocks unpaid reversal',()=>{
 assert.throws(()=>checkReversal(
  order({amount_paid:75})
 ));
});

test('processed stock blocks unpaid reversal',()=>{
 assert.throws(()=>checkReversal(
  order({stock_sync_status:'PROCESSED'})
 ));
});

test('fully funded order requires paid cancellation',()=>{
 assert.throws(()=>checkReversal(
  order({credit_applied:425})
 ));
});

test('order without applied credit is refused',()=>{
 assert.throws(()=>checkReversal(
  order({credit_applied:0})
 ));
});

test('existing payment attempt blocks credit restoration',async()=>{
 let calls=0;

 const db={
  query:async()=>{
   calls++;
   return {rowCount:1};
  }
 };

 await assert.rejects(
  ()=>cancelUnpaidCreditOrder(db,order()),
  /payment request already exists/
 );

 assert.equal(calls,1);
});

test('exact cancelled order retry performs no mutation',async()=>{
 let calls=0;

 const db={
  query:async(sql)=>{
   calls++;

   assert.match(sql,/SELECT/);

   return {
    rows:[{
     amount:'350.00',
     transaction_type:'REVERSED_APPLICATION'
    }]
   };
  }
 };

 const result=await cancelUnpaidCreditOrder(
  db,
  order({
   order_status:'Cancelled',
   payment_status:'Cancelled'
  })
 );

 assert.equal(result.alreadyCancelled,true);
 assert.equal(calls,1);
});

test('cancelled order without reversal evidence is refused',async()=>{
 const db={
  query:async()=>({rows:[]})
 };

 await assert.rejects(
  ()=>cancelUnpaidCreditOrder(
   db,
   order({
    order_status:'Cancelled',
    payment_status:'Cancelled'
   })
  ),
  /requires reconciliation/
 );
});

test('successful reversal records credit and cancellation',async()=>{
 const operations=[];

 const db={
  query:async(sql,params)=>{

   operations.push(sql);

   if(sql.includes('customer_payment_attempts')||
      sql.includes('clearance_reservations')||
      sql.includes('customer_order_cancellations')){
    return {rows:[],rowCount:0};
   }

   if(sql.includes('pg_advisory_xact_lock')){
    return {rows:[]};
   }

   if(sql.includes('GROUP BY credit_account_id')){
    return {
     rows:[{
      credit_account_id:'test-account',
      net_applied:'350.00'
     }]
    };
   }

   if(sql.includes('FROM public.customer_credit_accounts')){
    return {
     rows:[{
      id:'test-account',
      customer_email:'test@example.invalid',
      customer_phone:'0000000000'
     }]
    };
   }

   if(sql.includes('INSERT INTO public.customer_credit_transactions')){
    assert.match(sql,/REVERSED_APPLICATION/);
    assert.equal(params[2],'350.00');

    return {rowCount:1};
   }

   if(sql.includes('UPDATE public.orders')){
    return {
     rows:[{
      id:1,
      order_number:'SM-1234567890',
      order_status:'Cancelled',
      payment_status:'Cancelled',
      credit_applied:'350.00'
     }]
    };
   }

   throw Error('Unexpected simulated query');
  }
 };

 const result=await cancelUnpaidCreditOrder(db,order());

 assert.equal(result.restoredCreditCents,35000);
 assert.equal(result.payment_status,'Cancelled');

 assert.equal(
  operations.filter(sql=>
   sql.includes('INSERT INTO public.customer_credit_transactions')
  ).length,
  1
 );

 assert.equal(
  operations.filter(sql=>
   sql.includes('UPDATE public.orders')
  ).length,
  1
 );
});