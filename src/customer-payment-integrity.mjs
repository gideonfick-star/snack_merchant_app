// UI selection labels are not necessarily the persisted payment method.
export function persistedPaymentMethod(orderType, selection) {
  if (orderType === 'Collection') return 'Pending after stock confirmation';
  if (orderType !== 'Delivery') throw new Error('Choose delivery or collection.');
  if (selection === 'Pay Online' || selection === 'PayFast') return 'PayFast';
  if (selection === 'EFT / Proof of Payment' || selection === 'EFT') return selection;
  throw new Error('Choose a valid payment method.');
}

// A browser return/cancel URL is not proof of a payment or cancellation.
export function paymentReturnNotice(path, reference = '', fixture = false) {
  if (!['/payment-success', '/payment-cancelled'].includes(path)) return null;
  const referenceText = reference ? ` Order reference: ${reference}.` : '';
  const prefix = fixture ? 'Isolated test only. ' : '';
  return {
    title: path === '/payment-success' ? 'Payment confirmation pending' : 'Payment interrupted',
    message: prefix + (path === '/payment-success'
      ? 'You have returned from PayFast. We still need to verify the payment before preparing your order.'
      : 'You have left PayFast. Your payment and order status have not yet been verified.')
      + referenceText + ' Please contact us on WhatsApp 068 759 7884 before paying again or placing a replacement order.',
    type: path === '/payment-success' ? 'info' : 'warning'
  };
}
