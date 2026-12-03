'use strict';

const {
    cents,
    decimal
} = require('./customer-credit-application');

function paymentBreakdown(order) {
    if (!order) {
        throw Error('Saved order is required.');
    }

    const total = cents(order.total_amount);
    const credit = cents(order.credit_applied ?? 0);
    const cash = cents(order.amount_paid ?? 0);

    if (
        total <= 0 ||
        credit > total ||
        cash > total - credit
    ) {
        throw Error('Order payment balance requires reconciliation.');
    }

    return {
        totalCents: total,
        creditCents: credit,
        recordedCashCents: cash,
        cashRequiredCents: total - credit,
        outstandingCents: total - credit - cash
    };
}

// The expected gateway payment excludes customer credit.
// Existing recorded payments must be reconciled before
// allocating another payment attempt.
function gatewayAmountCents(order) {
    const result = paymentBreakdown(order);

    if (
        result.recordedCashCents !== 0 ||
        result.outstandingCents <= 0
    ) {
        throw Error('No new gateway payment can be allocated.');
    }

    return result.outstandingCents;
}

// Used when verifying the amount of an existing payment
// attempt, including an exact repeated gateway notification.
function expectedGatewayCents(order) {
    const total = cents(order.total_amount);
    const credit = cents(order.credit_applied ?? 0);

    if (total <= 0 || credit >= total) {
        throw Error('Invalid gateway settlement amount.');
    }

    return total - credit;
}

function gatewayVerificationOrder(order) {
    return {
        ...order,
        total_amount: decimal(expectedGatewayCents(order))
    };
}

module.exports = {
    paymentBreakdown,
    gatewayAmountCents,
    expectedGatewayCents,
    gatewayVerificationOrder
};