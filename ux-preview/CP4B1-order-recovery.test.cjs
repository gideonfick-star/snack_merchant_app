'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { submissionHash, requestHash, initialStatuses, insertCustomerOrder, recoverCustomerOrder } = require('../snack_merchant_backend/customer-order-recovery');
const token = () => crypto.randomBytes(32).toString('hex');
const payload = () => ({customerName:'Fixture',customerPhone:'0000000000',customerEmail:'fixture@example.invalid',orderType:'Delivery',deliveryAddress:'Fixture address',customerNotes:'',items:[{code:'TEST',size:'100g',price:30,qty:2}],totalAmount:129,deliveryFee:69,paymentMethod:'PayFast'});
// Simulate the unique index, without connecting to ANY database or service.
function fakePool() {
  const rows = new Map(); let next = 1;
  return {rows, async query(sql, args) {
    await Promise.resolve();
    if (sql.startsWith('SELECT')) return {rows: rows.has(args[0]) ? [rows.get(args[0])] : []};
    assert.match(sql, /ON CONFLICT \(checkout_submission_hash\) DO NOTHING/);
    const hash=args[14];
    if(rows.has(hash)) return {rows:[]};
    const row={id:next++,order_number:args[0],customer_name:args[1],order_type:args[4],total_amount:args[8],delivery_fee:args[9],payment_method:args[10],order_status:args[12],payment_status:args[13],checkout_submission_hash:hash,checkout_request_hash:args[15]};
    rows.set(hash,row);return {rows:[row]};
  }};
}
test('secret format and deterministic hash; raw token never stored as hash',()=>{const t=token();assert.equal(submissionHash(t),submissionHash(t));assert.notEqual(submissionHash(t),t);assert.throws(()=>submissionHash('SM-123'));});
test('canonical commercial request ignores analytics, not changed amounts or items',()=>{const p=payload();assert.equal(requestHash(p),requestHash({...p,gaClientId:'changed',orderStatus:'Paid'}));assert.notEqual(requestHash(p),requestHash({...p,totalAmount:130}));assert.notEqual(requestHash(p),requestHash({...p,items:[{...p.items[0],qty:3}]}));});
test('server assigns initial unpaid statuses rather than trusting client',()=>{assert.deepEqual(initialStatuses({...payload(),paymentStatus:'Paid'}),{orderStatus:'Awaiting Payment',paymentStatus:'Unpaid'});assert.deepEqual(initialStatuses({...payload(),orderType:'Collection',paymentMethod:'Pending after stock confirmation',deliveryFee:0}),{orderStatus:'Pending Stock Confirmation',paymentStatus:'Unpaid'});assert.throws(()=>initialStatuses({...payload(),orderType:'Collection'}));});
test('same submission returns original order; unrelated new order permitted',async()=>{const db=fakePool(),t=token(),p=payload();const a=await insertCustomerOrder(db,p,t),b=await insertCustomerOrder(db,p,t),c=await insertCustomerOrder(db,p,token());assert.equal(a.created,true);assert.equal(b.created,false);assert.deepEqual(a.order,b.order);assert.notEqual(c.order.id,a.order.id);assert.equal(db.rows.size,2);});
test('parallel identical requests simulate unique index conflict: one insert winner',async()=>{const db=fakePool(),t=token(),p=payload();const outcomes=await Promise.all(Array.from({length:20},()=>insertCustomerOrder(db,p,t)));assert.equal(outcomes.filter(x=>x.created).length,1);assert.equal(new Set(outcomes.map(x=>x.order.id)).size,1);assert.equal(db.rows.size,1);});
test('same token with changed request rejected, original unchanged',async()=>{const db=fakePool(),t=token(),p=payload();const a=await insertCustomerOrder(db,p,t);await assert.rejects(insertCustomerOrder(db,{...p,customerNotes:'changed'},t),{status:409});assert.deepEqual(await recoverCustomerOrder(db,t),a.order);});
test('recovery uses secret not order number; returns limited fields, reflects current status',async()=>{const db=fakePool(),t=token(),a=await insertCustomerOrder(db,payload(),t);assert.equal(await recoverCustomerOrder(db,token()),null);await assert.rejects(recoverCustomerOrder(db,a.order.order_number),{status:400});db.rows.get(submissionHash(t)).payment_status='Paid';const r=await recoverCustomerOrder(db,t);assert.equal(r.payment_status,'Paid');assert.deepEqual(Object.keys(r).sort(),['id','order_number','order_type','payment_method','order_status','payment_status','total_amount','delivery_fee'].sort());});
test('route gates feature, replay exits before email, keyed legacy payment links blocked',()=>{const s=fs.readFileSync(path.join(__dirname,'../snack_merchant_backend/server.js'),'utf8');assert.match(s,/CUSTOMER_CHECKOUT_RECOVERY_ENABLED !== "true"/);assert.ok(s.indexOf('if (!outcome.created) return res.json')<s.indexOf('// ================= NEW ORDER EMAIL NOTIFICATION'));assert.match(s,/if \(order.checkout_submission_hash\) return res.status\(409\)/);assert.match(s,/!verifiedOrder \|\| verifiedOrder.checkout_submission_hash/);});
