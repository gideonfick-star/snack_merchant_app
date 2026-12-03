'use strict';

// CP84DE5E - Financial allocation for cancellation
// of orders funded partly or entirely by customer credit.

const {
    cents,
    decimal
} = require('./customer-credit-application');

function fail(message,status=409) {
    throw Object.assign(new Error(message),{status});
}

function cancellationAmounts(order,disposition) {

    if (!order) {
        fail('Order not found.',404);
    }

    if (!['REFUND','CREDIT'].includes(disposition)) {
        fail('Invalid cancellation settlement method.',400);
    }

    if (order.payment_status !== 'Paid') {
        fail('Only paid orders are eligible.');
    }

    const total = cents(order.total_amount);
    const credit = cents(order.credit_applied ?? 0);

    if (
        total <= 0 ||
        credit > total ||
        cents(order.amount_refunded ?? 0) > 0 ||
        cents(order.amount_credited ?? 0) > 0
    ) {
        fail('Existing financial settlement requires review.');
    }

    if (credit > 0 && order.amount_paid == null) {
        fail('Actual cash payment requires reconciliation.');
    }

    const cash = order.amount_paid == null
        ? total
        : cents(order.amount_paid);

    if (cash + credit !== total) {
        fail('Recorded cash and credit do not match the order total.');
    }

    return {
        totalCents: total,
        cashPaidCents: cash,
        appliedCreditCents: credit,
        restoreCreditCents: credit,
        externalRefundCents:
            disposition === 'REFUND' ? cash : 0,
        issueCreditCents:
            disposition === 'CREDIT' ? cash : 0,
        totalCreditReturnedCents:
            credit + (disposition === 'CREDIT' ? cash : 0)
    };
}

function validateRefund(amounts,input) {

    const expected = amounts.externalRefundCents;

    if (expected === 0) {
        return null;
    }

    const reference =
        typeof input?.refundReference === 'string'
            ? input.refundReference.trim()
            : '';

    if (
        input?.refundAlreadyMade !== true ||
        input?.confirmedRefundCents !== expected ||
        !reference ||
        reference.length > 200
    ) {
        fail(
            'Confirm the actual completed refund, its exact cash amount and reference.',
            400
        );
    }

    return `REFUND:${reference}`;
}

// Must be invoked within the cancellation settlement
// database transaction after acquiring the order lock.

async function restoreAppliedCredit(db,order,reason) {

    const expected = cents(order.credit_applied ?? 0);

    if (!expected) {
        return {
            restoredCents: 0,
            accountId: null
        };
    }

    await db.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        ['tsm-customer-credit-identity']
    );

    const {rows} = await db.query(
        `SELECT credit_account_id,
                SUM(
                    CASE
                        WHEN transaction_type='APPLIED'
                        THEN amount
                        WHEN transaction_type='REVERSED_APPLICATION'
                        THEN -amount
                        ELSE 0
                    END
                )::text AS net_applied
         FROM public.customer_credit_transactions
         WHERE order_id=$1
           AND transaction_type IN
               ('APPLIED','REVERSED_APPLICATION')
         GROUP BY credit_account_id`,
        [order.id]
    );

    if (
        rows.length !== 1 ||
        cents(rows[0].net_applied) !== expected
    ) {
        fail('Applied credit ledger does not match the order.');
    }

    const accountId = rows[0].credit_account_id;

    const {rows:[account]} = await db.query(
        `SELECT id, customer_email, customer_phone
         FROM public.customer_credit_accounts
         WHERE id=$1
         FOR UPDATE`,
        [accountId]
    );

    if (!account) {
        fail('Original customer credit account is missing.');
    }

    const email = String(order.customer_email || '')
        .trim().toLowerCase();

    const phone = String(order.customer_phone || '')
        .trim();

    if (
        !email ||
        !phone ||
        String(account.customer_email || '')
            .trim().toLowerCase() !== email ||
        String(account.customer_phone || '')
            .trim() !== phone
    ) {
        fail('Customer credit identity requires reconciliation.');
    }

    const reference =
        `CUSTOMER-CANCEL-RESTORE:${order.order_number}`;

    await db.query(
        `INSERT INTO public.customer_credit_transactions
         (
            credit_account_id,
            order_id,
            transaction_type,
            amount,
            reference,
            reason,
            recorded_by
         )
         VALUES
         ($1,$2,'REVERSED_APPLICATION',$3,$4,$5,'Admin')`,
        [
            accountId,
            order.id,
            decimal(expected),
            reference,
            reason
        ]
    );

    return {
        restoredCents: expected,
        accountId,
        reference
    };
}

module.exports = {
    cancellationAmounts,
    validateRefund,
    restoreAppliedCredit
};