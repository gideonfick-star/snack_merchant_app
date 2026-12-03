'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    paymentBreakdown,
    gatewayAmountCents,
    expectedGatewayCents,
    gatewayVerificationOrder
} = require('../snack_merchant_backend/customer-credit-payment');

const {
    buildPaymentUrl
} = require('../snack_merchant_backend/customer-payfast-gateway');

function order(changes = {}) {
    return {
        order_number: 'SM-1234567890',
        total_amount: '425.00',
        credit_applied: '350.00',
        amount_paid: null,
        ...changes
    };
}

const env = {
    PAYFAST_URL:'https://sandbox.payfast.co.za/eng/process',
    APP_URL:'https://example.invalid',
    BACKEND_URL:'https://api.example.invalid',
    PAYFAST_MERCHANT_ID:'isolated-test',
    PAYFAST_MERCHANT_KEY:'isolated-test'
};

test('credit reduces payment without reducing sale value', () => {
    const r = paymentBreakdown(order());
    assert.equal(r.totalCents,42500);
    assert.equal(r.creditCents,35000);
    assert.equal(r.outstandingCents,7500);
});

test('ordinary order payment is unchanged', () => {
    assert.equal(
        gatewayAmountCents(order({credit_applied:0})),
        42500
    );
});

test('older orders without credit fields are supported', () => {
    assert.equal(
        gatewayAmountCents({total_amount:425}),
        42500
    );
});

test('credit-funded PayFast payment is R75', () => {
    assert.equal(gatewayAmountCents(order()),7500);
});

test('PayFast URL contains reduced amount', () => {
    const url = new URL(buildPaymentUrl(order(),env));
    assert.equal(url.searchParams.get('amount'),'75.00');
    assert.equal(url.searchParams.get('m_payment_id'),
        'SM-1234567890');
});

test('normal PayFast URL retains full amount', () => {
    const url = new URL(buildPaymentUrl(
        order({credit_applied:0}),env
    ));
    assert.equal(url.searchParams.get('amount'),'425.00');
});

test('notification verification uses reduced payment', () => {
    const original = order();
    const verification = gatewayVerificationOrder(original);

    assert.equal(verification.total_amount,'75.00');
    assert.equal(original.total_amount,'425.00');
});

test('fully covered order cannot allocate PayFast payment', () => {
    assert.throws(() =>
        gatewayAmountCents(order({credit_applied:425}))
    );
});

test('excess credit is refused', () => {
    assert.throws(() =>
        paymentBreakdown(order({credit_applied:500}))
    );
});

test('new gateway attempt after cash payment is refused', () => {
    assert.throws(() =>
        gatewayAmountCents(order({amount_paid:75}))
    );
});

test('repeated verified notification retains expected amount', () => {
    assert.equal(
        expectedGatewayCents(order({amount_paid:75})),
        7500
    );
});

test('recorded cash and credit cover original total', () => {
    assert.equal(
        paymentBreakdown(order({amount_paid:75}))
            .outstandingCents,
        0
    );
});