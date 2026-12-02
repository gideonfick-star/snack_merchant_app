import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { persistedPaymentMethod, paymentReturnNotice } from '../src/customer-payment-integrity.mjs';

test('Pay Online selection persists the exact PayFast value expected by normal-order ITN', () => {
  assert.equal(persistedPaymentMethod('Delivery', 'Pay Online'), 'PayFast');
  assert.equal(persistedPaymentMethod('Delivery', 'PayFast'), 'PayFast');
});
test('EFT and collection existing labels retained; invalid choices rejected', () => {
  assert.equal(persistedPaymentMethod('Delivery', 'EFT / Proof of Payment'), 'EFT / Proof of Payment');
  assert.equal(persistedPaymentMethod('Delivery', 'EFT'), 'EFT');
  assert.equal(persistedPaymentMethod('Collection', 'Pay Online'), 'Pending after stock confirmation');
  assert.throws(() => persistedPaymentMethod('', 'Pay Online'));
  assert.throws(() => persistedPaymentMethod('Delivery', 'Unrecognised'));
});
test('Neither return URL claims a verified result, and pending order reference is shown', () => {
  for (const path of ['/payment-success', '/payment-cancelled']) {
    const n = paymentReturnNotice(path, 'TEST-123');
    assert.match(n.message, /verif/i);
    assert.match(n.message, /TEST-123/);
    assert.match(n.message, /before paying again/);
    assert.doesNotMatch(n.message, /no payment was received|payment has been received successfully|marked as paid/i);
    assert.match(paymentReturnNotice(path, '', true).message, /^Isolated test only\./);
  }
  assert.equal(paymentReturnNotice('/'), null);
});
test('App uses normalized payload and return effect performs no order mutation, network call or marker deletion', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /paymentMethod: persistedPaymentMethod\(customer.orderType, paymentMethod\)/);
  const start = app.indexOf('// Payment return URLs are navigation signals');
  const end = app.indexOf('const generatePayFastLinkForOrder', start);
  assert.ok(start >= 0 && end > start);
  const effect = app.slice(start, end);
  assert.match(effect, /paymentReturnNotice\(window.location.pathname, reference, ISOLATED_INTEGRATION\)/);
  assert.doesNotMatch(effect, /fetch\(|axios\.|removeItem\(|setItem\(|setOrderSuccessType\(/);
  assert.doesNotMatch(app, /Your order has been marked as Paid and will now be prepared/);
});
