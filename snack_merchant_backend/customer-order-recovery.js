'use strict';
const crypto = require('node:crypto');

// The browser generates a 256-bit random secret. Only its hash is persisted.
// A database row ID or order number alone is never recovery authorisation.
function submissionHash(secret) {
  if (typeof secret !== 'string' || !/^[0-9a-f]{64}$/.test(secret)) {
    const e = new Error('Invalid checkout submission reference.'); e.status = 400; throw e;
  }
  return crypto.createHash('sha256').update('tsm-checkout-v1:').update(secret).digest('hex');
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
function requestHash(p) {
  // Analytics and browser-supplied statuses are intentionally not part of the commercial request.
  const fields = ['customerName','customerPhone','customerEmail','orderType','deliveryAddress','customerNotes','items','totalAmount','deliveryFee','paymentMethod'];
  const commercial = Object.fromEntries(fields.map(k => [k, p[k] ?? null]));
  return crypto.createHash('sha256').update(JSON.stringify(canonical(commercial))).digest('hex');
}
function initialStatuses(p) {
  if (p.orderType === 'Collection' && p.paymentMethod === 'Pending after stock confirmation' && Number(p.deliveryFee || 0) === 0) {
    return { orderStatus: 'Pending Stock Confirmation', paymentStatus: 'Unpaid' };
  }
  if (p.orderType === 'Delivery' && ['EFT','EFT / Proof of Payment','PayFast'].includes(p.paymentMethod)) {
    return { orderStatus: 'Awaiting Payment', paymentStatus: 'Unpaid' };
  }
  const e = new Error('Invalid delivery or payment selection.'); e.status = 400; throw e;
}
function publicOrder(row) {
  return { id: row.id, order_number: row.order_number, invoice_number: row.invoice_number, order_type: row.order_type, payment_method: row.payment_method,
    order_status: row.order_status, payment_status: row.payment_status, total_amount: row.total_amount, delivery_fee: row.delivery_fee };
}
const recoveryFields = 'id, order_number, invoice_number, order_type, payment_method, order_status, payment_status, total_amount, delivery_fee, checkout_request_hash';
async function findSubmission(pool, hash) {
  const result = await pool.query(`SELECT ${recoveryFields} FROM public.orders WHERE checkout_submission_hash = $1 LIMIT 1`, [hash]);
  return result.rows[0] || null;
}
function checkReplay(row, hash) {
  if (row.checkout_request_hash !== hash) {
    const e = new Error('This checkout reference belongs to a different submission. Recover the existing order before placing another order.'); e.status = 409; throw e;
  }
  return publicOrder(row);
}
async function insertCustomerOrder(pool, payload, secret, verifyNewOrder) {
  const hash = submissionHash(secret);
  const fingerprint = requestHash(payload);
  const statuses = initialStatuses(payload);
  const existing = await findSubmission(pool, hash);
  if (existing) return { created: false, order: checkReplay(existing, fingerprint) };
  if (verifyNewOrder) payload = await verifyNewOrder(payload);
  const orderNumber = `SM-${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
  // No check-then-insert race: PostgreSQL enforces the unique key atomically.
  const result = await pool.query(`INSERT INTO public.orders (
    order_number, customer_name, customer_phone, customer_email, order_type, delivery_address, customer_notes,
    items, total_amount, delivery_fee, payment_method, ga_client_id, order_status, payment_status,
    checkout_submission_hash, checkout_request_hash
  ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
  ON CONFLICT (checkout_submission_hash) DO NOTHING RETURNING ${recoveryFields}`, [
    orderNumber, payload.customerName, payload.customerPhone, payload.customerEmail ?? null, payload.orderType,
    payload.deliveryAddress || null, payload.customerNotes || null, JSON.stringify(payload.items), payload.totalAmount,
    payload.deliveryFee || 0, payload.paymentMethod, payload.gaClientId || null, statuses.orderStatus, statuses.paymentStatus, hash, fingerprint
  ]);
  if (result.rows[0]) return { created: true, order: publicOrder(result.rows[0]) };
  // A conflicting concurrent insert has committed before this separate SELECT.
  const winner = await findSubmission(pool, hash);
  if (!winner) throw new Error('Checkout outcome is uncertain. Recover using the same submission reference.');
  return { created: false, order: checkReplay(winner, fingerprint) };
}
async function recoverCustomerOrder(pool, secret) {
  const row = await findSubmission(pool, submissionHash(secret));
  return row ? publicOrder(row) : null;
}
module.exports = { submissionHash, requestHash, initialStatuses, publicOrder, insertCustomerOrder, recoverCustomerOrder };
