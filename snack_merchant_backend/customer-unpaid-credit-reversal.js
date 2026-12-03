'use strict';

const {
 cents,
 checkOrder
}=require('./customer-credit-application');

const {
 restoreAppliedCredit
}=require('./customer-credit-cancellation');

function fail(message,status=409){
 throw Object.assign(new Error(message),{status});
}

function checkReversal(order){

 const amounts=checkOrder(order);

 if(amounts.appliedCents<=0){
  fail('No applied customer credit exists.');
 }

 if(amounts.outstandingCents<=0){
  fail('Fully funded orders require paid-order cancellation.');
 }

 return amounts;
}

// Called inside the existing Admin order transaction.
// The caller already holds the order row lock.

async function cancelUnpaidCreditOrder(db,order){

 const credit=cents(order.credit_applied??0);

 if(credit<=0){
  fail('No applied credit exists.');
 }

 // An exact repeat must not restore the credit twice.

 if(
  order.order_status==='Cancelled'&&
  order.payment_status==='Cancelled'
 ){

  const reference=
   `CUSTOMER-CANCEL-RESTORE:${order.order_number}`;

  const {rows}=await db.query(
   `SELECT amount,transaction_type
    FROM public.customer_credit_transactions
    WHERE order_id=$1 AND reference=$2`,
   [order.id,reference]
  );

  if(
   rows.length!==1||
   rows[0].transaction_type!=='REVERSED_APPLICATION'||
   cents(rows[0].amount)!==credit
  ){
   fail('Existing cancellation requires reconciliation.');
  }

  return {
   id:order.id,
   order_number:order.order_number,
   order_status:'Cancelled',
   payment_status:'Cancelled',
   alreadyCancelled:true
  };
 }

 checkReversal(order);

 // Outstanding payment attempts are deliberately blocked.
 // A late gateway payment must not arrive after cancellation.

 const attempt=await db.query(
  `SELECT 1 FROM public.customer_payment_attempts
   WHERE order_id=$1 LIMIT 1`,
  [order.id]
 );

 if(attempt.rowCount){
  fail('A payment request already exists. Reconcile the payment before cancelling.');
 }

 const clearance=await db.query(
  `SELECT 1 FROM public.clearance_reservations
   WHERE order_id=$1 LIMIT 1`,
  [order.id]
 );

 if(clearance.rowCount){
  fail('Clearance orders require separate reconciliation.');
 }

 const cancellation=await db.query(
  `SELECT 1 FROM public.customer_order_cancellations
   WHERE order_id=$1 LIMIT 1`,
  [order.id]
 );

 if(cancellation.rowCount){
  fail('A separate cancellation request already exists.');
 }

 const restored=await restoreAppliedCredit(
  db,
  order,
  'Admin cancelled unpaid order and restored applied customer credit.'
 );

 if(restored.restoredCents!==credit){
  fail('Credit restoration could not be verified.');
 }

 // Keep original credit_applied for financial history.
 // The reversal transaction records the credit returned.

 const {rows:[saved]}=await db.query(
  `UPDATE public.orders
   SET order_status='Cancelled',
       payment_status='Cancelled',
       updated_at=CURRENT_TIMESTAMP
   WHERE id=$1
   RETURNING id,order_number,order_status,
             payment_status,credit_applied`,
  [order.id]
 );

 if(
  !saved||
  saved.order_status!=='Cancelled'||
  saved.payment_status!=='Cancelled'||
  cents(saved.credit_applied)!==credit
 ){
  fail('Cancellation could not be verified.');
 }

 return {
  ...saved,
  restoredCreditCents:credit
 };
}

module.exports={
 checkReversal,
 cancelUnpaidCreditOrder
};