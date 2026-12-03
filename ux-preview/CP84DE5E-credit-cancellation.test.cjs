'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    cancellationAmounts,
    validateRefund
} = require('../snack_merchant_backend/customer-credit-cancellation');

function order(changes={}) {
    return {
        id:1,
        order_number:'SM-1234567890',
        total_amount:'425.00',
        credit_applied:'350.00',
        amount_paid:'75.00',
        amount_refunded:'0.00',
        amount_credited:'0.00',
        payment_status:'Paid',
        ...changes
    };
}

test('refund only actual cash and restore applied credit',()=>{
    const r=cancellationAmounts(order(),'REFUND');

    assert.equal(r.externalRefundCents,7500);
    assert.equal(r.restoreCreditCents,35000);
    assert.equal(r.issueCreditCents,0);
});

test('credit settlement restores credit and converts cash',()=>{
    const r=cancellationAmounts(order(),'CREDIT');

    assert.equal(r.externalRefundCents,0);
    assert.equal(r.restoreCreditCents,35000);
    assert.equal(r.issueCreditCents,7500);
    assert.equal(r.totalCreditReturnedCents,42500);
});

test('fully credit-funded order requires no cash refund',()=>{
    const r=cancellationAmounts(
        order({
            credit_applied:'425.00',
            amount_paid:'0.00'
        }),
        'REFUND'
    );

    assert.equal(r.externalRefundCents,0);
    assert.equal(r.restoreCreditCents,42500);
});

test('fully funded credit settlement does not duplicate credit',()=>{
    const r=cancellationAmounts(
        order({
            credit_applied:'425.00',
            amount_paid:'0.00'
        }),
        'CREDIT'
    );

    assert.equal(r.issueCreditCents,0);
    assert.equal(r.totalCreditReturnedCents,42500);
});

test('ordinary cash order retains original refund value',()=>{
    const r=cancellationAmounts(
        order({
            credit_applied:0,
            amount_paid:425
        }),
        'REFUND'
    );

    assert.equal(r.externalRefundCents,42500);
    assert.equal(r.restoreCreditCents,0);
});

test('ordinary cash order can issue full customer credit',()=>{
    const r=cancellationAmounts(
        order({
            credit_applied:0,
            amount_paid:425
        }),
        'CREDIT'
    );

    assert.equal(r.issueCreditCents,42500);
});

test('incorrect recorded cash amount is refused',()=>{
    assert.throws(()=>{
        cancellationAmounts(
            order({amount_paid:425}),
            'REFUND'
        );
    });
});

test('missing cash evidence on credit order is refused',()=>{
    assert.throws(()=>{
        cancellationAmounts(
            order({amount_paid:null}),
            'REFUND'
        );
    });
});

test('existing refund is refused',()=>{
    assert.throws(()=>{
        cancellationAmounts(
            order({amount_refunded:75}),
            'REFUND'
        );
    });
});

test('unpaid order is refused',()=>{
    assert.throws(()=>{
        cancellationAmounts(
            order({payment_status:'Unpaid'}),
            'CREDIT'
        );
    });
});

test('refund exceeding actual cash is refused',()=>{
    const r=cancellationAmounts(order(),'REFUND');

    assert.throws(()=>{
        validateRefund(r,{
            refundAlreadyMade:true,
            confirmedRefundCents:42500,
            refundReference:'ISOLATED-TEST'
        });
    });
});

test('exact actual cash refund is accepted',()=>{
    const r=cancellationAmounts(order(),'REFUND');

    assert.equal(
        validateRefund(r,{
            refundAlreadyMade:true,
            confirmedRefundCents:7500,
            refundReference:'ISOLATED-TEST'
        }),
        'REFUND:ISOLATED-TEST'
    );
});

test('credit settlement requires no external refund',()=>{
    const r=cancellationAmounts(order(),'CREDIT');

    assert.equal(validateRefund(r,{}),null);
});

test('refund must have actual confirmation',()=>{
    const r=cancellationAmounts(order(),'REFUND');

    assert.throws(()=>{
        validateRefund(r,{
            confirmedRefundCents:7500,
            refundReference:'ISOLATED-TEST'
        });
    });
});