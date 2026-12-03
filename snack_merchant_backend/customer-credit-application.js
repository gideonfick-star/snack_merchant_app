'use strict';

// CP84DE5A - Customer credit application foundation.
// Not registered as a production mutation endpoint.
// DE5B must integrate payment and cancellation processing before activation.

function fail(message, status = 409) {
    throw Object.assign(new Error(message), { status });
}

function cents(value) {
    if (
        value === null ||
        value === undefined ||
        value === '' ||
        (typeof value !== 'number' && typeof value !== 'string')
    ) {
        fail('A financial amount requires review.');
    }

    const n = Number(value);
    const result = Math.round(n * 100);

    if (
        !Number.isSafeInteger(result) ||
        result < 0 ||
        Math.abs(n * 100 - result) > 0.000001
    ) {
        fail('Invalid financial amount.');
    }

    return result;
}

function decimal(value) {
    if (!Number.isSafeInteger(value) || value < 0) {
        fail('Invalid financial amount.');
    }
    return (value / 100).toFixed(2);
}

function validId(value) {
    if (!/^[1-9]\d{0,17}$/.test(String(value))) {
        fail('Invalid order reference.', 400);
    }
    return String(value);
}

function identity(order) {
    const email = String(order.customer_email || '')
        .trim().toLowerCase();

    const phone = String(order.customer_phone || '').trim();

    if (!email || !phone) {
        fail('Both customer email and phone are required.');
    }

    return { email, phone };
}

function checkOrder(order) {
    if (!order) fail('Order not found.', 404);

    if (
        !order.checkout_submission_hash ||
        String(order.order_number).startsWith('SM-CL-') ||
        order.is_clearance
    ) {
        fail('This order requires separate financial reconciliation.');
    }

    if (order.payment_status !== 'Unpaid') {
        fail('Only unpaid orders are eligible.');
    }

    if (
        cents(order.amount_paid ?? 0) !== 0 ||
        cents(order.amount_refunded ?? 0) !== 0 ||
        cents(order.amount_credited ?? 0) !== 0
    ) {
        fail('Existing payments or settlements require reconciliation.');
    }

    if (
        order.stock_sync_status ||
        order.stock_synced_at ||
        order.amendment_stock_sync_status
    ) {
        fail('Stock has already been processed or requires review.');
    }

    const collection =
        order.order_type === 'Collection' &&
        order.order_status === 'Collection Approved' &&
        cents(order.delivery_fee ?? 0) === 0;

    const delivery =
        order.order_type === 'Delivery' &&
        order.order_status === 'Awaiting Payment' &&
        !!String(order.delivery_address || '').trim() &&
        cents(order.delivery_fee ?? 0) > 0;

    if (!collection && !delivery) {
        fail('Confirm collection stock or delivery before applying credit.');
    }

    if (
        !['EFT', 'EFT / Proof of Payment', 'PayFast']
            .includes(order.payment_method)
    ) {
        fail('The payment method requires confirmation.');
    }

    if (
        !Array.isArray(order.items) ||
        !order.items.length ||
        order.items.some(i =>
            !i || i.isNovemberSpecial || i.clearanceProductId
        )
    ) {
        fail('Promotional or unsupported order items require review.');
    }

    const total = cents(order.total_amount);
    const applied = cents(order.credit_applied ?? 0);

    if (!total || applied > total) {
        fail('The saved order balance requires review.');
    }

    identity(order);

    return {
        totalCents: total,
        appliedCents: applied,
        outstandingCents: total - applied
    };
}

function calculateApplication(order, available, requested) {
    const amounts = checkOrder(order);

    if (
        !Number.isSafeInteger(available) ||
        available < 0
    ) {
        fail('The credit balance requires reconciliation.');
    }

    if (
        !Number.isSafeInteger(requested) ||
        requested <= 0
    ) {
        fail('Enter a positive credit amount.', 400);
    }

    if (requested > available) {
        fail('Insufficient available customer credit.');
    }

    if (requested > amounts.outstandingCents) {
        fail('Credit exceeds the outstanding order balance.');
    }

    return {
        totalCents: amounts.totalCents,
        previousCreditCents: amounts.appliedCents,
        appliedCents: requested,
        cumulativeCreditCents: amounts.appliedCents + requested,
        outstandingCents: amounts.outstandingCents - requested,
        remainingCreditCents: available - requested,
        fullyCovered: requested === amounts.outstandingCents
    };
}

async function transaction(pool, operation) {
    const db = await pool.connect();

    try {
        await db.query('BEGIN');
        const result = await operation(db);
        await db.query('COMMIT');
        return result;
    } catch (error) {
        try {
            await db.query('ROLLBACK');
        } catch {}
        throw error;
    } finally {
        db.release();
    }
}

async function findAccount(db, order) {
    const { email, phone } = identity(order);

    // Same identity lock used by the DE4 credit issuance engine.
    await db.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        ['tsm-customer-credit-identity']
    );

    const { rows } = await db.query(
        `SELECT id, customer_email, customer_phone
         FROM public.customer_credit_accounts
         WHERE lower(btrim(customer_email))=$1
            OR btrim(customer_phone)=$2
         FOR UPDATE`,
        [email, phone]
    );

    if (
        rows.length > 1 ||
        rows.some(row =>
            String(row.customer_email || '')
                .trim().toLowerCase() !== email ||
            String(row.customer_phone || '').trim() !== phone
        )
    ) {
        fail('Customer credit identity is ambiguous. Review first.');
    }

    return rows[0] || null;
}

async function availableBalance(db, accountId) {
    const { rows: [row] } = await db.query(
        `SELECT COALESCE(SUM(
            CASE
                WHEN transaction_type IN
                    ('ISSUED','REVERSED_APPLICATION')
                THEN amount
                ELSE -amount
            END
        ),0)::text AS balance
        FROM public.customer_credit_transactions
        WHERE credit_account_id=$1`,
        [accountId]
    );

    return cents(row.balance);
}

async function lockedOrder(db, id) {
    const { rows: [order] } = await db.query(
        'SELECT * FROM public.orders WHERE id=$1 FOR UPDATE',
        [validId(id)]
    );

    if (!order) fail('Order not found.', 404);

    const amounts = checkOrder(order);

    const attempt = await db.query(
        `SELECT 1 FROM public.customer_payment_attempts
         WHERE order_id=$1 LIMIT 1`,
        [id]
    );

    if (attempt.rowCount) {
        fail('A payment request already exists. Reconcile it first.');
    }

    const clearance = await db.query(
        `SELECT 1 FROM public.clearance_reservations
         WHERE order_id=$1 LIMIT 1`,
        [id]
    );

    if (clearance.rowCount) {
        fail('Clearance orders require their existing workflow.');
    }

    const cancellation = await db.query(
        `SELECT 1 FROM public.customer_order_cancellations
         WHERE order_id=$1 LIMIT 1`,
        [id]
    );

    if (cancellation.rowCount) {
        fail('A cancellation request already exists.');
    }

    return { order, amounts };
}

async function preview(pool, id) {
    return transaction(pool, async db => {
        const { order, amounts } = await lockedOrder(db, id);
        const account = await findAccount(db, order);

        const balance = account
            ? await availableBalance(db, account.id)
            : 0;

        return {
            success: true,
            orderNumber: order.order_number,
            revision: Number(order.revision_number),
            totalCents: amounts.totalCents,
            appliedCents: amounts.appliedCents,
            outstandingCents: amounts.outstandingCents,
            availableCreditCents: balance,
            maximumApplicationCents:
                Math.min(balance, amounts.outstandingCents),
            executionEnabled: false
        };
    });
}

// Transaction engine retained for DE5B integration.
// No production endpoint invokes this function in DE5A.
async function apply(pool, id, input) {
    id = validId(id);

    const reason = typeof input?.reason === 'string'
        ? input.reason.trim()
        : '';

    const requestId = String(input?.requestId || '');

    if (
        !reason ||
        reason.length > 500 ||
        input?.confirmed !== true ||
        !/^[a-zA-Z0-9-]{16,80}$/.test(requestId) ||
        !Number.isSafeInteger(input?.amountCents) ||
        input.amountCents <= 0 ||
        !Number.isSafeInteger(input?.expectedRevision) ||
        !Number.isSafeInteger(input?.expectedOutstandingCents)
    ) {
        fail('Confirm the credit amount and reason.', 400);
    }

    const reference = `CUSTOMER-CREDIT-APPLY:${id}:${requestId}`;

    return transaction(pool, async db => {
        const { rows: [original] } = await db.query(
            'SELECT * FROM public.orders WHERE id=$1 FOR UPDATE',
            [id]
        );

        if (!original) fail('Order not found.', 404);

        const { rows: [prior] } = await db.query(
            `SELECT order_id, amount, reason, transaction_type
             FROM public.customer_credit_transactions
             WHERE reference=$1`,
            [reference]
        );

        if (prior) {
            if (
                String(prior.order_id) !== id ||
                prior.transaction_type !== 'APPLIED' ||
                cents(prior.amount) !== input.amountCents ||
                prior.reason !== reason
            ) {
                fail('The previous credit request differs.');
            }

            return {
                success: true,
                alreadyApplied: true,
                refreshRequired: true,
                reference
            };
        }

        const { order, amounts } = await lockedOrder(db, id);

        if (
            Number(order.revision_number) !== input.expectedRevision ||
            amounts.outstandingCents !== input.expectedOutstandingCents
        ) {
            fail('The order changed. Refresh before applying credit.');
        }

        const account = await findAccount(db, order);

        if (!account) {
            fail('No matching customer credit account exists.');
        }

        const balance = await availableBalance(db, account.id);

        const result = calculateApplication(
            order, balance, input.amountCents
        );

        await db.query(
            `INSERT INTO public.customer_credit_transactions
             (credit_account_id, order_id, transaction_type,
              amount, reference, reason, recorded_by)
             VALUES($1,$2,'APPLIED',$3,$4,$5,'Admin')`,
            [
                account.id,
                id,
                decimal(result.appliedCents),
                reference,
                reason
            ]
        );

        const updated = await db.query(
            `UPDATE public.orders
             SET credit_applied=$2,
                 payment_status=CASE
                     WHEN $3::boolean THEN 'Paid'
                     ELSE payment_status
                 END,
                 order_status=CASE
                     WHEN $3::boolean THEN 'Paid'
                     ELSE order_status
                 END,
                 amount_paid=CASE
                     WHEN $3::boolean THEN 0
                     ELSE amount_paid
                 END,
                 updated_at=CURRENT_TIMESTAMP
             WHERE id=$1
             RETURNING id, payment_status, order_status,
                       total_amount, credit_applied, amount_paid`,
            [
                id,
                decimal(result.cumulativeCreditCents),
                result.fullyCovered
            ]
        );

        if (updated.rowCount !== 1) {
            fail('Order credit update could not be verified.');
        }

        const saved = updated.rows[0];

        if (
            cents(saved.total_amount) !== result.totalCents ||
            cents(saved.credit_applied) !==
                result.cumulativeCreditCents
        ) {
            fail('Saved financial amounts could not be verified.');
        }

        if (
            result.fullyCovered &&
            (
                saved.payment_status !== 'Paid' ||
                saved.order_status !== 'Paid' ||
                saved.amount_paid == null ||
                cents(saved.amount_paid) !== 0
            )
        ) {
            fail('Fully credit-funded payment could not be verified.');
        }

        return {
            success: true,
            reference,
            ...result,
            orderId: id,
            paymentStatus: saved.payment_status,
            stockSyncRequired: result.fullyCovered
        };
    });
}

module.exports = {
    cents,
    decimal,
    identity,
    checkOrder,
    calculateApplication,
    preview,
    apply
};