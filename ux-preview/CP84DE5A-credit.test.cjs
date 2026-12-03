'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    cents,
    decimal,
    identity,
    checkOrder,
    calculateApplication
} = require('../snack_merchant_backend/customer-credit-application');

function order(changes = {}) {
    return {
        id: 1,
        order_number: 'SM-1234567890',
        checkout_submission_hash: 'isolated-test',
        customer_email: 'test@example.invalid',
        customer_phone: '0000000000',
        payment_status: 'Unpaid',
        payment_method: 'EFT',
        order_status: 'Collection Approved',
        order_type: 'Collection',
        total_amount: '425.00',
        delivery_fee: '0.00',
        credit_applied: '0.00',
        amount_paid: null,
        amount_refunded: '0.00',
        amount_credited: '0.00',
        revision_number: 0,
        items: [{id:'test',qty:1,price:425}],
        ...changes
    };
}

test('exact monetary conversion', () => {
    assert.equal(cents('350.00'), 35000);
    assert.equal(decimal(7500), '75.00');
});

test('invalid monetary amounts refused', () => {
    for (const n of [-1, '1.001', null, '', Infinity]) {
        assert.throws(() => cents(n));
    }
});

test('R350 credit against R425 leaves R75 payable', () => {
    const r = calculateApplication(order(),35000,35000);
    assert.equal(r.outstandingCents,7500);
    assert.equal(r.totalCents,42500);
    assert.equal(r.remainingCreditCents,0);
    assert.equal(r.fullyCovered,false);
});

test('fully funded order retains unused customer credit', () => {
    const r = calculateApplication(order(),50000,42500);
    assert.equal(r.outstandingCents,0);
    assert.equal(r.remainingCreditCents,7500);
    assert.equal(r.fullyCovered,true);
});

test('insufficient credit is refused', () => {
    assert.throws(() =>
        calculateApplication(order(),10000,15000)
    );
});

test('credit exceeding order total is refused', () => {
    assert.throws(() =>
        calculateApplication(order(),50000,45000)
    );
});

test('existing credit is included in outstanding balance', () => {
    const r = calculateApplication(
        order({credit_applied:'100.00'}),35000,20000
    );
    assert.equal(r.cumulativeCreditCents,30000);
    assert.equal(r.outstandingCents,12500);
});

test('paid orders are refused', () => {
    assert.throws(() =>
        checkOrder(order({payment_status:'Paid'}))
    );
});

test('unapproved collection requests are refused', () => {
    assert.throws(() =>
        checkOrder(order({
            order_status:'Pending Stock Confirmation'
        }))
    );
});

test('processed stock orders are refused', () => {
    assert.throws(() =>
        checkOrder(order({stock_sync_status:'PROCESSED'}))
    );
});

test('both customer identity fields are mandatory', () => {
    assert.throws(() =>
        identity(order({customer_email:''}))
    );
    assert.throws(() =>
        identity(order({customer_phone:''}))
    );
});

test('promotional orders are refused', () => {
    assert.throws(() =>
        checkOrder(order({
            items:[{isNovemberSpecial:true}]
        }))
    );
});

test('existing cash payments require reconciliation', () => {
    assert.throws(() =>
        checkOrder(order({amount_paid:'50.00'}))
    );
});

test('approved delivery order is supported', () => {
    const r = checkOrder(order({
        order_type:'Delivery',
        order_status:'Awaiting Payment',
        delivery_address:'Isolated test address',
        delivery_fee:'69.00'
    }));
    assert.equal(r.outstandingCents,42500);
});