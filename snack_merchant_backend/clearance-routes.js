// November 2026 clearance. Isolated from ordinary /orders checkout.
// This is a staged module: checkout remains OFF until payment lifecycle integration.
module.exports = function registerClearanceRoutes(app, pool, requireAdminAuth) {
  const promotionCode = 'NOV2026-30';
  const campaignActive = false; // Retired campaign; historical payment lifecycle remains enabled.
  // Checkout stays disabled until payment verification is tested end-to-end.
  const enabled = () => process.env.CLEARANCE_CHECKOUT_ENABLED === 'true' && process.env.CLEARANCE_PAYMENT_INTEGRATION_VERIFIED === 'true';
  const money = n => Math.round(Number(n) * 100);
  const reservationMinutes = method => method === 'PayFast' ? 30 : 1440;
  const error = (message, status = 400) => Object.assign(new Error(message), { status });

  // Live MAIN stock is authoritative; reservations remain in Customer App.
  // Never use a stale catalogue quantity if Stock Control cannot be reached.
  const specialVariantIds = Object.freeze({
    1: 'b3785ee0-0ef2-4035-99a9-690292c8e392',
    2: 'e068a584-e906-40f4-9ff0-8e28be16a27f',
    3: '2633e7cc-ba98-4ee2-938e-baba9556cf5b',
    4: 'eba0e514-14be-447e-9d75-f89262895b81',
    5: 'edf37286-4c93-48f2-8ecf-ffa77ee1289a',
    6: '9902984f-b9d9-499b-9b5f-6031c851199f',
    7: 'aaba69f9-f39a-4389-ab67-9742a3f670a0',
    8: 'f457a87e-35eb-4ed0-a4f6-d07792de9427',
    9: '19d63ae9-8a3d-4a67-8d8e-b2e14c8e84c0',
    10: 'f90f2f7f-dec0-4c0e-8631-7b0576ebd7bb',
  });
  async function getLiveSpecialAvailability(client, productIds) {
    if (typeof app.locals.fetchMainStockAvailability !== 'function') {
      throw error('Live MAIN stock is unavailable. Please try again shortly.', 503);
    }
    const response = await app.locals.fetchMainStockAvailability();
    const byVariant = new Map((response.items || []).map(r => [String(r.variant_id), r]));
    const reserved = await client.query(`
  SELECT
    r.clearance_product_id,
    COALESCE(SUM(r.quantity), 0)::integer AS qty
  FROM public.clearance_reservations r
  JOIN public.orders o ON o.id = r.order_id
  WHERE r.clearance_product_id = ANY($1::bigint[])
    AND (
      r.status = 'RESERVED'
      OR (
        r.status = 'CONFIRMED'
        AND o.stock_sync_status IS DISTINCT FROM 'PROCESSED'
      )
    )
  GROUP BY r.clearance_product_id`, [productIds]);
    const reservedById = new Map(reserved.rows.map(r => [Number(r.clearance_product_id), Number(r.qty)]));
    const result = new Map();
    for (const id of productIds) {
      const variantId = specialVariantIds[id];
      const row = byVariant.get(variantId);
      if (!variantId || !row) throw error('MAIN stock information is incomplete. Please try again shortly.', 503);
      const onHand = row.is_active ? Number(row.quantity_on_hand) : 0;
      if (!Number.isFinite(onHand) || onHand < 0) throw error('Invalid MAIN stock information.', 503);
      result.set(id, Math.max(0, Math.floor(onHand) - (reservedById.get(id) || 0)));
    }
    return result;
  }


  app.get('/clearance-products', async (req, res) => {
    if (!campaignActive) return res.json({ success: true, promotionCode, preview: false, products: [] });
    // Local development preview only. Never expose inactive products in production.
    const remoteIp = req.socket.remoteAddress || '';
    const loopback = remoteIp === '127.0.0.1' || remoteIp === '::1' || remoteIp === '::ffff:127.0.0.1';
    const localPreview = process.env.NODE_ENV !== 'production' &&
      loopback && ['localhost', '127.0.0.1'].includes(req.hostname);

    try {
      const { rows } = await pool.query(`
        SELECT id, product_name, pack_size, retail_price, promotional_price,
               available_quantity, best_before
        FROM public.clearance_products
        WHERE promotion_code = $1 AND (active = TRUE OR $2::boolean = TRUE)
        ORDER BY id`, [promotionCode, localPreview]);
      let availability = new Map();
let stockAvailabilityVerified = false;

try {
  availability = await getLiveSpecialAvailability(
    pool,
    rows.map(row => Number(row.id))
  );
  stockAvailabilityVerified = true;
} catch (stockError) {
  console.error(
    "NOVEMBER SPECIALS STOCK AVAILABILITY ERROR:",
    stockError.message
  );
}
      res.json({ success: true, promotionCode, preview: localPreview, products: rows.map(row => ({
  ...row,
  stock_variant_id: specialVariantIds[Number(row.id)] || null,
 stock_availability_verified: stockAvailabilityVerified,
available_quantity: stockAvailabilityVerified
  ? (availability.get(Number(row.id)) ?? 0)
  : null,
        retail_price: Number(row.retail_price),
        promotional_price: Number(row.promotional_price)
      })) });
    } catch (err) {
      console.error('CLEARANCE CATALOGUE ERROR:', err);
      res.status(500).json({ success: false, error: 'Unable to load clearance products' });
    }
  });

  // Call only from a trusted, authenticated workflow after payment verification.
  // Both order and reservation rows are locked so repeated notifications cannot
  // double-confirm or double-release a reservation.
  async function transitionReservation(orderId, action, client) {
    const orderResult = await client.query(
      'SELECT id, payment_status, order_status FROM public.orders WHERE id = $1 FOR UPDATE',
      [orderId]
    );
    if (!orderResult.rows.length) throw error('Order not found.', 404);
    const order = orderResult.rows[0];
    const { rows } = await client.query(`
      SELECT id, clearance_product_id, quantity, status
      FROM public.clearance_reservations WHERE order_id = $1
      ORDER BY clearance_product_id FOR UPDATE`, [orderId]);
    if (!rows.length) throw error('No clearance reservations for this order.', 404);
    const statuses = new Set(rows.map(r => r.status));
    if (action === 'CONFIRMED') {
      if (statuses.has('RELEASED') || statuses.has('EXPIRED')) {
        throw error('Reservation already released. Manual stock reconciliation required.', 409);
      }
      if (statuses.size === 1 && statuses.has('CONFIRMED')) return { changed: false, order };
      // An unswept reservation can already be past its deadline. Never
      // automatically mark such a payment as fulfilled: review it manually.
      // This check runs while holding the order and reservation row locks.
      const overdue = await client.query(`
        SELECT COUNT(*)::int AS count FROM public.clearance_reservations
        WHERE order_id = $1 AND status = 'RESERVED'
          AND (expires_at IS NULL OR expires_at <= clock_timestamp())`, [orderId]);
      if (overdue.rows[0].count > 0) {
        throw error('Reservation deadline passed. Manual payment and stock reconciliation required.', 409);
      }
      await client.query(`UPDATE public.clearance_reservations
        SET status = 'CONFIRMED' WHERE order_id = $1 AND status = 'RESERVED'`, [orderId]);
      await client.query(`UPDATE public.orders SET payment_status = 'Paid',
        order_status = 'Paid', updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [orderId]);
      return { changed: true, order };
    }
    if (action === 'RELEASED') {
      if (order.payment_status === 'Paid' || statuses.has('CONFIRMED')) {
        throw error('Paid or confirmed stock cannot be released automatically.', 409);
      }
      if (statuses.size === 1 && statuses.has('RELEASED')) return { changed: false, order };
      for (const row of rows) {
        if (row.status !== 'RESERVED') continue;
        await client.query(`UPDATE public.clearance_products
          SET available_quantity = available_quantity + $1
          WHERE id = $2`, [row.quantity, row.clearance_product_id]);
      }
      await client.query(`UPDATE public.clearance_reservations
        SET status = 'RELEASED' WHERE order_id = $1 AND status = 'RESERVED'`, [orderId]);
      await client.query(`UPDATE public.orders SET order_status = 'Cancelled',
        payment_status = 'Cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [orderId]);
      return { changed: true, order };
    }
    if (action === 'EXPIRED') {
      if (order.payment_status === 'Paid' || statuses.has('CONFIRMED')) return { changed: false, order };
      const expired = rows.filter(r => r.status === 'RESERVED');
      if (!expired.length) return { changed: false, order };
      // Recheck the database clock after locking the order and reservation rows.
      const due = await client.query(`SELECT COUNT(*)::int AS due
        FROM public.clearance_reservations
        WHERE order_id = $1 AND status = 'RESERVED'
          AND expires_at IS NOT NULL AND expires_at <= CURRENT_TIMESTAMP`, [orderId]);
      if (due.rows[0].due !== expired.length) return { changed: false, order };
      for (const row of expired) {
        await client.query(`UPDATE public.clearance_products
          SET available_quantity = available_quantity + $1 WHERE id = $2`,
          [row.quantity, row.clearance_product_id]);
      }
      await client.query(`UPDATE public.clearance_reservations SET status = 'EXPIRED'
        WHERE order_id = $1 AND status = 'RESERVED'`, [orderId]);
      await client.query(`UPDATE public.orders SET order_status = 'Expired',
        payment_status = 'Expired', updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [orderId]);
      return { changed: true, order };
    }
    throw error('Invalid reservation action.');
  }
  // Shared reservation transition for combined customer checkout.
  // The caller must authenticate/verify payment where applicable,
  // and owns the database transaction.
  app.locals.transitionClearanceReservation = transitionReservation;
  // Expire online clearance reservations only; never touch Stock Control.
  // Lock the order first, as PayFast confirmation does, to serialize races.
  async function sweepExpiredReservations() {
    if (!enabled()) return 0;
    const pending = await pool.query(`
      SELECT DISTINCT r.order_id FROM public.clearance_reservations r
      JOIN public.orders o ON o.id = r.order_id
      WHERE r.status = 'RESERVED' AND r.expires_at <= CURRENT_TIMESTAMP
        AND o.payment_status IS DISTINCT FROM 'Paid'
      ORDER BY r.order_id LIMIT 100`);
    let changed = 0;
    for (const { order_id } of pending.rows) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await transitionReservation(order_id, 'EXPIRED', client);
        await client.query('COMMIT');
        if (result.changed) changed++;
      } catch (err) {
        await client.query('ROLLBACK');
        console.error('CLEARANCE EXPIRY ERROR:', order_id, err);
      } finally { client.release(); }
    }
    return changed;
  }
  // The interval is intentionally disabled until both production checkout gates pass.
  // Avoid overlapping sweeps within this Node process.
  let expirySweepRunning = false;
  const expiryTimer = setInterval(async () => {
    if (!enabled() || expirySweepRunning) return;
    expirySweepRunning = true;
    try { await sweepExpiredReservations(); }
    catch (err) { console.error('CLEARANCE EXPIRY SWEEP ERROR:', err); }
    finally { expirySweepRunning = false; }
  }, 60000);
  expiryTimer.unref?.();

  // Local-only transactional expiry test. All synthetic orders, reservations and
  // stock changes are rolled back, including when an assertion fails.
  app.post('/clearance-orders/expiry-dry-run', async (req, res) => {
    const ip = req.socket.remoteAddress || '';
    const allowed = process.env.NODE_ENV !== 'production' &&
      process.env.CLEARANCE_LOCAL_DRY_RUN === 'true' &&
      ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip) &&
      ['localhost', '127.0.0.1'].includes(req.hostname);
    if (!allowed) return res.status(403).json({ success: false, error: 'Local expiry test disabled.' });

    let client;
    let rolledBack = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const { rows } = await client.query(`
        SELECT id, available_quantity, promotional_price, product_name, pack_size
        FROM public.clearance_products
        WHERE promotion_code = $1 AND available_quantity >= 1
        ORDER BY id LIMIT 1 FOR UPDATE`, [promotionCode]);
      if (!rows.length) throw error('No clearance product with available stock for expiry test.', 409);
      const product = rows[0];
      const initialStock = Number(product.available_quantity);
      const assert = (condition, message) => {
        if (!condition) throw error('Expiry test failed: ' + message, 500);
      };
      const readStock = async () => {
        const r = await client.query('SELECT available_quantity FROM public.clearance_products WHERE id = $1', [product.id]);
        return Number(r.rows[0].available_quantity);
      };
      const createTestOrder = async (suffix, paymentMethod, paymentStatus) => {
        const orderNumber = `SM-CL-EXPIRY-TEST-${Date.now()}-${Math.floor(Math.random() * 1000000)}-${suffix}`;
        const items = JSON.stringify([{
          clearanceProductId: Number(product.id), name: product.product_name,
          size: product.pack_size, qty: 1, price: Number(product.promotional_price), promotionCode
        }]);
        const inserted = await client.query(`
          INSERT INTO public.orders (
            order_number, customer_name, customer_phone, customer_email,
            order_type, delivery_address, customer_notes, items, total_amount,
            delivery_fee, payment_method, ga_client_id, payment_status, order_status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14)
          RETURNING id`, [orderNumber, 'Local Expiry Test', '0000000000', null,
            'Collection', null, 'Rolled back local expiry test', items,
            Number(product.promotional_price), 0, paymentMethod, null,
            paymentStatus, paymentStatus]);
        const orderId = inserted.rows[0].id;
        await client.query(`UPDATE public.clearance_products
          SET available_quantity = available_quantity - 1 WHERE id = $1`, [product.id]);
        await client.query(`INSERT INTO public.clearance_reservations
          (clearance_product_id, order_id, quantity, status, expires_at)
          VALUES ($1,$2,1,'RESERVED',CURRENT_TIMESTAMP - INTERVAL '1 minute')`,
          [product.id, orderId]);
        return orderId;
      };

      const unpaidId = await createTestOrder('UNPAID', 'EFT', 'Awaiting Payment');
      assert(await readStock() === initialStock - 1, 'initial reservation did not reduce stock');
      const first = await transitionReservation(unpaidId, 'EXPIRED', client);
      const statusResult = await client.query(
        'SELECT status FROM public.clearance_reservations WHERE order_id = $1', [unpaidId]);
      const stockAfterExpiry = await readStock();
      assert(first.changed === true, 'expired reservation not processed');
      assert(statusResult.rows[0]?.status === 'EXPIRED', 'reservation status not EXPIRED');
      assert(stockAfterExpiry === initialStock, 'expired stock not restored exactly once');

      const second = await transitionReservation(unpaidId, 'EXPIRED', client);
      assert(second.changed === false, 'duplicate expiry was processed');
      assert(await readStock() === initialStock, 'duplicate expiry changed stock');

      const paidId = await createTestOrder('PAID', 'PayFast', 'Paid');
      assert(await readStock() === initialStock - 1, 'paid test reservation did not reduce stock');
      const paid = await transitionReservation(paidId, 'EXPIRED', client);
      const paidStatus = await client.query(
        'SELECT status FROM public.clearance_reservations WHERE order_id = $1', [paidId]);
      assert(paid.changed === false, 'paid reservation expired');
      assert(paidStatus.rows[0]?.status === 'RESERVED', 'paid reservation status changed');
      assert(await readStock() === initialStock - 1, 'paid reservation stock was restored');

      await client.query('ROLLBACK');
      rolledBack = true;
      return res.json({ success: true, dryRun: true, rolledBack: true,
        payfastMinutes: 30, eftMinutes: 1440,
        productId: Number(product.id), initialStock,
        expiryRestoredUnits: stockAfterExpiry - (initialStock - 1),
        expiredReservationStatus: 'EXPIRED',
        duplicateExpiryIgnored: !second.changed,
        paidReservationProtected: !paid.changed,
        message: 'Expiry, duplicate protection and paid-order protection verified; all test writes rolled back.' });
    } catch (err) {
      console.error('CLEARANCE EXPIRY DRY RUN ERROR:', err);
      if (client && !rolledBack) {
        try { await client.query('ROLLBACK'); rolledBack = true; }
        catch (rollbackError) { console.error('CLEARANCE EXPIRY TEST ROLLBACK ERROR:', rollbackError); }
      }
      return res.status(err.status || 500).json({ success: false, dryRun: true,
        rolledBack, error: err.status ? err.message : 'Expiry dry run failed.' });
    } finally {
      if (client) {
        if (!rolledBack) {
          try { await client.query('ROLLBACK'); }
          catch (rollbackError) { console.error('CLEARANCE EXPIRY TEST ROLLBACK ERROR:', rollbackError); }
        }
        client.release();
      }
    }
  });

  // Local-only live PayFast payment-page / cancellation test. No order is
  // created and no stock is reserved. NEVER complete payment for this reference.
  app.post('/clearance-orders/payfast-page-test', (req, res) => {
    const ip = req.socket.remoteAddress || '';
    const allowed = process.env.NODE_ENV !== 'production' &&
      process.env.CLEARANCE_LOCAL_DRY_RUN === 'true' &&
      ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip) &&
      ['localhost', '127.0.0.1'].includes(req.hostname);
    if (!allowed) return res.status(403).json({ success: false, error: 'Local payment-page test disabled.' });
    const base = process.env.PAYFAST_URL || '';
    if (base !== 'https://www.payfast.co.za/eng/process') {
      return res.status(409).json({ success: false, error: 'Expected live PayFast payment URL for this cancellation-only test.' });
    }
    if (!process.env.PAYFAST_MERCHANT_ID || !process.env.PAYFAST_MERCHANT_KEY ||
        !process.env.APP_URL || !process.env.BACKEND_URL) {
      return res.status(409).json({ success: false, error: 'PayFast test configuration incomplete.' });
    }
    const crypto = require('crypto');
    const ref = `SM-CL-PAGE-TEST-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const paymentData = {
      merchant_id: process.env.PAYFAST_MERCHANT_ID,
      merchant_key: process.env.PAYFAST_MERCHANT_KEY,
      return_url: `${process.env.APP_URL}/payment-success`,
      cancel_url: `${process.env.APP_URL}/payment-cancelled`,
      notify_url: `${process.env.BACKEND_URL}/payfast-notify`,
      name_first: 'Clearance Test',
      email_address: 'test@example.com',
      m_payment_id: ref,
      amount: '14.00',
      item_name: 'Clearance payment page cancellation test'
    };
    const encode = value => encodeURIComponent(String(value)).replace(/%20/g, '+');
    const parts = Object.entries(paymentData).map(([key, value]) => `${key}=${encode(value)}`);
    const passphrase = (process.env.PAYFAST_PASSPHRASE || '').trim();
    if (passphrase) parts.push(`passphrase=${encode(passphrase)}`);
    paymentData.signature = crypto.createHash('md5').update(parts.join('&')).digest('hex');
    const url = `${base}?${new URLSearchParams(paymentData).toString()}`;
    res.json({ success: true, testOnly: true, noOrderCreated: true,
      noStockReserved: true, orderReference: ref, amount: 14,
      paymentUrl: url,
      warning: 'Live payment page. Inspect and CANCEL ONLY. Do not complete a payment.' });
  });

  // Only the verified PayFast notification handler can call this method.
  // The caller owns the transaction and must COMMIT/ROLLBACK.
  app.locals.confirmClearanceReservation = async (orderId, client) => {
    const result = await client.query(
      'SELECT payment_method FROM public.orders WHERE id = $1 FOR UPDATE', [orderId]);
    if (!result.rows.length || result.rows[0].payment_method !== 'PayFast') {
      throw error('Not a PayFast clearance order.', 409);
    }
    return transitionReservation(orderId, 'CONFIRMED', client);
  };

  // Local-only payment lifecycle test. Uses the same confirmation function as
  // verified PayFast ITNs and the same transition as authorised EFT reconciliation.
  // This does NOT validate PayFast signatures or make an external payment.
  app.post('/clearance-orders/payment-dry-run', async (req, res) => {
    const ip = req.socket.remoteAddress || '';
    const allowed = process.env.NODE_ENV !== 'production' &&
      process.env.CLEARANCE_LOCAL_DRY_RUN === 'true' &&
      ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip) &&
      ['localhost', '127.0.0.1'].includes(req.hostname);
    if (!allowed) return res.status(403).json({ success: false, error: 'Local payment test disabled.' });

    let client;
    let transactionStarted = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      transactionStarted = true;
      const { rows } = await client.query(`
        SELECT id, available_quantity, promotional_price, product_name, pack_size
        FROM public.clearance_products
        WHERE promotion_code = $1 AND available_quantity >= 1
        ORDER BY id LIMIT 1 FOR UPDATE`, [promotionCode]);
      if (!rows.length) throw error('No clearance product available for payment test.', 409);
      const product = rows[0];
      const initialStock = Number(product.available_quantity);
      const assert = (ok, message) => { if (!ok) throw error('Payment test failed: ' + message, 500); };
      const stock = async () => {
        const result = await client.query('SELECT available_quantity FROM public.clearance_products WHERE id = $1', [product.id]);
        return Number(result.rows[0].available_quantity);
      };
      const reservationStatus = async orderId => {
        const result = await client.query('SELECT status FROM public.clearance_reservations WHERE order_id = $1', [orderId]);
        return result.rows[0]?.status;
      };
      const paymentStatus = async orderId => {
        const result = await client.query('SELECT payment_status FROM public.orders WHERE id = $1', [orderId]);
        return result.rows[0]?.payment_status;
      };
      const makeOrder = async (method, expired) => {
        const orderNumber = `SM-CL-PAYMENT-TEST-${Date.now()}-${require('crypto').randomUUID()}`;
        const items = JSON.stringify([{clearanceProductId: Number(product.id),
          name: product.product_name, size: product.pack_size, qty: 1,
          price: Number(product.promotional_price), promotionCode}]);
        const inserted = await client.query(`
          INSERT INTO public.orders (
            order_number, customer_name, customer_phone, customer_email,
            order_type, delivery_address, customer_notes, items, total_amount,
            delivery_fee, payment_method, ga_client_id, payment_status, order_status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14)
          RETURNING id`, [orderNumber, 'Local Payment Test', '0000000000', null,
            'Collection', null, 'Rollback-only payment lifecycle test', items,
            Number(product.promotional_price), 0, method, null,
            'Awaiting Payment', 'Awaiting Payment']);
        const orderId = inserted.rows[0].id;
        await client.query(`UPDATE public.clearance_products
          SET available_quantity = available_quantity - 1 WHERE id = $1`, [product.id]);
        await client.query(`INSERT INTO public.clearance_reservations
          (clearance_product_id, order_id, quantity, status, expires_at)
          VALUES ($1,$2,1,'RESERVED',CURRENT_TIMESTAMP + ($3::integer * INTERVAL '1 minute'))`,
          [product.id, orderId, expired ? -1 : reservationMinutes(method)]);
        return orderId;
      };

      const payfastId = await makeOrder('PayFast', false);
      assert(await stock() === initialStock - 1, 'PayFast reservation did not reserve one unit');
      const payfastFirst = await app.locals.confirmClearanceReservation(payfastId, client);
      assert(payfastFirst.changed === true, 'PayFast confirmation did not change state');
      assert(await reservationStatus(payfastId) === 'CONFIRMED', 'PayFast reservation not confirmed');
      assert(await paymentStatus(payfastId) === 'Paid', 'PayFast order not paid');
      assert(await stock() === initialStock - 1, 'PayFast confirmation deducted stock again');
      const payfastRepeat = await app.locals.confirmClearanceReservation(payfastId, client);
      assert(payfastRepeat.changed === false, 'duplicate PayFast confirmation was applied');
      assert(await stock() === initialStock - 1, 'duplicate PayFast confirmation changed stock');

      const eftId = await makeOrder('EFT', false);
      assert(await stock() === initialStock - 2, 'EFT reservation did not reserve one unit');
      const eftFirst = await transitionReservation(eftId, 'CONFIRMED', client);
      assert(eftFirst.changed === true, 'EFT confirmation did not change state');
      assert(await reservationStatus(eftId) === 'CONFIRMED', 'EFT reservation not confirmed');
      assert(await paymentStatus(eftId) === 'Paid', 'EFT order not paid');
      assert(await stock() === initialStock - 2, 'EFT confirmation deducted stock again');
      const eftRepeat = await transitionReservation(eftId, 'CONFIRMED', client);
      assert(eftRepeat.changed === false, 'duplicate EFT confirmation was applied');
      assert(await stock() === initialStock - 2, 'duplicate EFT confirmation changed stock');

      // Expired by clock, but not yet swept: confirmation must be rejected.
      const unsweptId = await makeOrder('PayFast', true);
      const unsweptStock = await stock();
      await client.query('SAVEPOINT unswept_payment_rejection');
      let unsweptPaymentRejected = false;
      try { await app.locals.confirmClearanceReservation(unsweptId, client); }
      catch (err) {
        unsweptPaymentRejected = err.status === 409;
        await client.query('ROLLBACK TO SAVEPOINT unswept_payment_rejection');
      }
      assert(unsweptPaymentRejected, 'expired but unswept PayFast reservation was confirmed');
      assert(await reservationStatus(unsweptId) === 'RESERVED', 'unswept rejection changed reservation');
      assert(await paymentStatus(unsweptId) === 'Awaiting Payment', 'unswept rejection changed payment');
      assert(await stock() === unsweptStock, 'unswept rejection changed stock');
      const unsweptExpiry = await transitionReservation(unsweptId, 'EXPIRED', client);
      assert(unsweptExpiry.changed === true, 'unswept reservation could not expire');
      assert(await stock() === unsweptStock + 1, 'unswept expiry did not restore stock');

      const lateId = await makeOrder('PayFast', true);
      const beforeExpiry = await stock();
      const expiry = await transitionReservation(lateId, 'EXPIRED', client);
      assert(expiry.changed === true, 'late-payment reservation did not expire');
      assert(await stock() === beforeExpiry + 1, 'expired reservation stock not restored');
      // A rejected statement would abort a PostgreSQL transaction; isolate the
      // expected rejection in a savepoint and roll back to it before assertions.
      await client.query('SAVEPOINT late_payment_rejection');
      let latePaymentRejected = false;
      try { await app.locals.confirmClearanceReservation(lateId, client); }
      catch (err) {
        latePaymentRejected = err.status === 409;
        await client.query('ROLLBACK TO SAVEPOINT late_payment_rejection');
      }
      assert(latePaymentRejected, 'late PayFast confirmation was not rejected');
      assert(await reservationStatus(lateId) === 'EXPIRED', 'late payment changed expired status');
      assert(await paymentStatus(lateId) === 'Expired', 'late payment changed expired order');
      assert(await stock() === initialStock - 2, 'late payment changed restored stock');

      await client.query('ROLLBACK');
      transactionStarted = false;
      return res.json({success: true, dryRun: true, rolledBack: true,
        productId: Number(product.id), initialStock,
        payfastConfirmed: true, payfastDuplicateIgnored: true,
        eftConfirmed: true, eftDuplicateIgnored: true,
        noDoubleStockDeduction: true, unsweptExpiredPaymentRejected: true, latePayfastRejected: true,
        message: 'Local payment confirmation scenarios passed; all test writes rolled back. External PayFast verification not tested.'});
    } catch (err) {
      console.error('CLEARANCE PAYMENT DRY RUN ERROR:', err);
      return res.status(err.status || 500).json({success: false,
        error: err.status ? err.message : 'Payment dry-run failed; check backend logs.'});
    } finally {
      if (client) {
        if (transactionStarted) {
          try { await client.query('ROLLBACK'); }
          catch (rollbackErr) { console.error('CLEARANCE PAYMENT TEST ROLLBACK ERROR:', rollbackErr); }
        }
        client.release();
      }
    }
  });

  // The current website's admin order-status endpoint has no authentication.
  // Use a separate, fail-closed admin token for clearance status changes.
  app.post('/clearance-orders/:id/reconcile', requireAdminAuth, async (req, res) => {

    const action = req.body?.action;
    if (!['CONFIRMED', 'RELEASED'].includes(action)) {
      return res.status(400).json({ success: false, error: 'Invalid action.' });
    }
    if (action === 'CONFIRMED') {
      const method = await pool.query('SELECT payment_method FROM public.orders WHERE id = $1', [req.params.id]);
      if (method.rows[0]?.payment_method === 'PayFast') {
        return res.status(409).json({ success: false,
          error: 'PayFast clearance orders require verified PayFast notification.' });
      }
    }
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid order ID.' });
    }
    // This endpoint belongs exclusively to the separate Specials checkout.
    // Mixed SM-* orders use the normal Orders Dashboard and its EFT workflow.
    const orderLookup = await pool.query(
      'SELECT order_number FROM public.orders WHERE id = $1', [id]
    );
    if (!orderLookup.rows.length ||
        !String(orderLookup.rows[0].order_number).startsWith('SM-CL-')) {
      return res.status(409).json({ success: false,
        error: 'Use the normal Orders Dashboard for mixed customer orders.' });
    }
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const result = await transitionReservation(id, action, client);
      await client.query('COMMIT');
      // EFT reconciliation is authenticated above. Only a confirmed paid order
      // can be sent to Stock Control; failures are retained for safe recovery.
      let stockSync = null;
      if (action === 'CONFIRMED' && typeof app.locals.syncPaidNovemberSpecialOrder === 'function') {
        try {
          stockSync = await app.locals.syncPaidNovemberSpecialOrder(id);
        } catch (syncError) {
          console.error('CLEARANCE EFT STOCK SYNC FAILED:', id, syncError);
          stockSync = { success: false, requiresReview: true };
        }
      }
      res.json({ success: true, action, changed: result.changed, stockSync });
    } catch (err) {
      if (client) await client.query('ROLLBACK');
      console.error('CLEARANCE RECONCILIATION ERROR:', err);
      res.status(err.status || 500).json({ success: false, error: err.status ? err.message : 'Reconciliation failed.' });
    } finally {
      if (client) client.release();
    }
  });


  // Admin-only order status override.
  // This updates Customer App status only.
  // It does NOT alter payments, reservations, stock or sales.
  app.patch('/clearance-orders/:id/admin-status', requireAdminAuth, async (req, res) => {
    const id = Number(req.params.id);
    const status = req.body?.orderStatus;

    const allowedStatuses = [
      'Paid',
      'Cancelled',
      'Ready for Collection',
      'Dispatched',
      'Closed'
    ];

    if (!Number.isSafeInteger(id) || id <= 0 ||
        !allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid order status request.'
      });
    }

    try {
      const result = await pool.query(
        `UPDATE public.orders
         SET order_status = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2
           AND order_number LIKE 'SM-CL-%'
         RETURNING id, order_number, order_status`,
        [status, id]
      );

      if (!result.rows.length) {
        return res.status(404).json({
          success: false,
          error: 'Clearance order not found.'
        });
      }

      return res.json({
        success: true,
        order: result.rows[0]
      });
    } catch (err) {
      console.error('ADMIN CLEARANCE STATUS UPDATE ERROR:', err);
      return res.status(500).json({
        success: false,
        error: 'Unable to update order status.'
      });
    }
  });


  // Authenticated clearance fulfilment changes. Payment confirmation is NOT handled here.
  app.patch('/clearance-orders/:id/fulfilment', requireAdminAuth, async (req, res) => {

    const id = Number(req.params.id);
    const status = req.body?.orderStatus;
    if (!Number.isSafeInteger(id) || id <= 0 || !['Ready for Collection', 'Dispatched', 'Closed'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Invalid clearance fulfilment request.' });
    }
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const result = await client.query(`SELECT o.id, o.payment_status, o.order_status,
        (SELECT COUNT(*)::int FROM public.clearance_reservations WHERE order_id = o.id AND status = 'CONFIRMED') AS confirmed,
        (SELECT COUNT(*)::int FROM public.clearance_reservations WHERE order_id = o.id) AS total
        FROM public.orders o WHERE o.id = $1 FOR UPDATE`, [id]);
      const order = result.rows[0];
      if (!order || !order.total) throw error('Clearance order not found.', 404);
      if (order.payment_status !== 'Paid' || order.confirmed !== order.total) {
        throw error('Confirm payment and stock reservation before fulfilment.', 409);
      }
      if (['Cancelled', 'Expired'].includes(order.order_status)) throw error('Order is no longer active.', 409);
      const updated = await client.query(`UPDATE public.orders SET order_status = $1, updated_at = CURRENT_TIMESTAMP
        WHERE id = $2 RETURNING *`, [status, id]);
      await client.query('COMMIT');
      res.json({ success: true, order: updated.rows[0] });
    } catch (err) {
      if (client) await client.query('ROLLBACK');
      res.status(err.status || 500).json({ success: false, error: err.status ? err.message : 'Unable to update fulfilment.' });
    } finally { if (client) client.release(); }
  });

  // A successful transaction reserves stock, creates the order, and records
  // the reservation atomically. Do NOT enable until the PayFast ITN,
  // cancellation and manual EFT reconciliation routes are wired to reservations.
  // Local-only dry run: executes the real SQL path, then always rolls back.
  // Requires an explicit temporary environment opt-in; never available in production.
  app.post(['/clearance-orders', '/clearance-orders/dry-run'], async (req, res) => {
    if (!campaignActive) return res.status(410).json({ success: false, error: 'The November Special has ended.' });
    const dryRun = req.path === '/clearance-orders/dry-run';
    const remoteIp = req.socket.remoteAddress || '';
    const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remoteIp);
    const localTestAllowed = process.env.NODE_ENV !== 'production' &&
      process.env.CLEARANCE_LOCAL_DRY_RUN === 'true' && loopback &&
      ['localhost', '127.0.0.1'].includes(req.hostname);
    if (dryRun && !localTestAllowed) return res.status(403).json({
      success: false, error: 'Local clearance dry run is disabled.'
    });
    if (!dryRun && !enabled()) return res.status(503).json({
      success: false,
      error: 'Clearance checkout is not yet enabled.'
    });

    let client;
    try {
      const body = req.body || {};
      const name = String(body.customerName || '').trim();
      const phone = String(body.customerPhone || '').trim();
      const email = String(body.customerEmail || '').trim();
      const orderType = String(body.orderType || '').trim();
      const paymentMethod = String(body.paymentMethod || '').trim();
      if (!name || !phone || !['Delivery', 'Collection'].includes(orderType)) {
        throw error('Valid customer name, phone and order type are required.');
      }
      if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 30) {
        throw error('Select at least one clearance product.');
      }
      if (orderType === 'Delivery' && !String(body.deliveryAddress || '').trim()) {
        throw error('A delivery address is required.');
      }
      // Checkout methods are restricted to the existing options; payment method
      // confirmation/fulfilment is integrated in the next milestone.
      if (!['EFT', 'PayFast'].includes(paymentMethod)) throw error('Choose EFT or PayFast.');

      const quantities = new Map();
      for (const item of body.items) {
        const id = Number(item.clearanceProductId);
        const qty = Number(item.qty);
        if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(qty) || qty <= 0 || qty > 315) {
          throw error('Invalid clearance product or quantity.');
        }
        quantities.set(id, (quantities.get(id) || 0) + qty);
      }
      if ([...quantities.values()].some(qty => qty > 315)) throw error('Quantity limit exceeded.');

      client = await pool.connect();
      await client.query('BEGIN');
      const ids = [...quantities.keys()].sort((a, b) => a - b);
      const { rows } = await client.query(`
        SELECT id, product_name, pack_size, promotional_price, available_quantity
        FROM public.clearance_products
        WHERE promotion_code = $1 AND (active = TRUE OR $3::boolean = TRUE) AND id = ANY($2::bigint[])
        ORDER BY id FOR UPDATE`, [promotionCode, ids, dryRun]);
      if (rows.length !== ids.length) throw error('A selected special is no longer available.', 409);
      // The product rows are locked: competing Specials reservations serialize here.
      const liveAvailability = await getLiveSpecialAvailability(client, ids);

      let subtotalCents = 0;
      let weightGrams = 0;
      const savedItems = [];
      for (const row of rows) {
        const qty = quantities.get(Number(row.id));
        const liveAvailable = liveAvailability.get(Number(row.id)) ?? 0;
        if (qty > liveAvailable) {
          throw error(`Only ${liveAvailable} packs remain for ${row.product_name} ${row.pack_size}.`, 409);
        }
        const sizeMatch = /^([0-9]+)g$/i.exec(row.pack_size);
        if (!sizeMatch) throw error('Unsupported clearance pack size.', 500);
        const unitCents = money(row.promotional_price);
        if (!Number.isSafeInteger(unitCents) || unitCents < 0) throw error('Invalid stored promotional price.', 500);
        subtotalCents += unitCents * qty;
        weightGrams += Number(sizeMatch[1]) * qty;
        savedItems.push({
          clearanceProductId: Number(row.id),
          name: row.product_name, size: row.pack_size, qty,
          price: unitCents / 100, promotionCode
        });
      }
      const weightKg = weightGrams / 1000;
      let feeCents = 0;
      if (orderType === 'Delivery') {
        const tier = [[5, 69], [10, 119], [15, 179], [20, 249]].find(([max]) => weightKg <= max);
        if (!tier) throw error('Delivery orders over 20 kg are not supported.');
        feeCents = tier[1] * 100;
      }
      const totalCents = subtotalCents + feeCents;
      if (!Number.isSafeInteger(totalCents) || totalCents <= 0) throw error('Invalid order total.');

      const orderNumber = `SM-CL-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
      const inserted = await client.query(`
        INSERT INTO public.orders (
          order_number, customer_name, customer_phone, customer_email,
          order_type, delivery_address, customer_notes, items, total_amount,
          delivery_fee, payment_method, ga_client_id, payment_status, order_status
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14)
        RETURNING *`, [
          orderNumber, name, phone, email || null, orderType,
          String(body.deliveryAddress || '').trim() || null,
          String(body.customerNotes || '').slice(0, 2000) || null,
          JSON.stringify(savedItems), totalCents / 100, feeCents / 100,
          paymentMethod || null, body.gaClientId || null,
          'Awaiting Payment', 'Awaiting Payment'
        ]);
      const order = inserted.rows[0];
      for (const item of savedItems) {
        await client.query(`
          UPDATE public.clearance_products
          SET available_quantity = $1
          WHERE id = $2`, [
            liveAvailability.get(item.clearanceProductId) - item.qty,
            item.clearanceProductId
          ]);
        await client.query(`
          INSERT INTO public.clearance_reservations
            (clearance_product_id, order_id, quantity, status, expires_at)
          VALUES ($1,$2,$3,'RESERVED',CURRENT_TIMESTAMP + ($4::integer * INTERVAL '1 minute'))`,
          [item.clearanceProductId, order.id, item.qty, reservationMinutes(paymentMethod)]);
      }
      if (dryRun) {
        // Check that the reservation was actually written inside the transaction.
        const verification = await client.query(`
          SELECT COUNT(*)::int AS reservation_count,
                 COALESCE(SUM(quantity), 0)::int AS reserved_units
          FROM public.clearance_reservations WHERE order_id = $1 AND status = 'RESERVED'`,
          [order.id]);
        const checked = verification.rows[0];
        if (checked.reservation_count !== savedItems.length ||
            checked.reserved_units !== savedItems.reduce((sum, item) => sum + item.qty, 0)) {
          throw error('Dry-run reservation verification failed.', 500);
        }
        await client.query('ROLLBACK');
        client.release();
        client = null;
        return res.json({ success: true, dryRun: true, rolledBack: true,
          orderWouldBeCreated: true, reservationCount: checked.reservation_count,
          reservedUnits: checked.reserved_units, items: savedItems,
          subtotal: subtotalCents / 100, deliveryFee: feeCents / 100,
          totalAmount: totalCents / 100,
          message: 'Transaction rolled back; no order or stock reservation was retained.' });
      }
      await client.query('COMMIT');
      res.status(201).json({ success: true, order, subtotal: subtotalCents / 100,
        deliveryFee: feeCents / 100, totalAmount: totalCents / 100 });
      // Notify only for committed real orders; notification failure cannot roll back the order.
      if (typeof app.locals.notifyClearanceOrder === 'function') {
        void app.locals.notifyClearanceOrder(order).catch(err =>
          console.error('CLEARANCE NOTIFICATION ERROR:', err));
      }
    } catch (err) {
      if (client) {
        try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('CLEARANCE ROLLBACK ERROR:', rollbackError); }
      }
      console.error('CLEARANCE ORDER ERROR:', err);
      res.status(err.status || 500).json({ success: false,
        error: err.status ? err.message : 'Unable to reserve clearance products.' });
    } finally {
      if (client) client.release();
    }
  });
};
