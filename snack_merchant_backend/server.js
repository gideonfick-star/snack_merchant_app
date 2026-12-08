require("dotenv").config();
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { Pool } = require("pg");
const crypto = require("crypto");
const { Resend } = require("resend");
const cookieParser = require("cookie-parser");
const { insertCustomerOrder, recoverCustomerOrder } = require("./customer-order-recovery");

const resend = new Resend(process.env.RESEND_API_KEY);

// Clearance orders use the same Resend email notification protocol as normal orders.
const escapeOrderHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[ch]));
async function notifyNewClearanceOrder(order) {
  try {
    const items = typeof order.items === 'string' ? JSON.parse(order.items) : (order.items || []);
    const money = (n) => `R${Number(n || 0).toFixed(2)}`;
    const rows = items.map(i => `<tr><td>${escapeOrderHtml(i.name)}</td><td>${escapeOrderHtml(i.size)}</td><td>${Number(i.qty)}</td><td>${money(i.price)}</td></tr>`).join('');
    const html = `<div style="font-family:Arial,sans-serif;max-width:700px;color:#222">
      <div style="background:#111;color:#d4af37;padding:18px"><h2>THE SNACK MERCHANT</h2><p style="color:#fff">New November Clearance Order</p></div>
      <p><strong>Order:</strong> ${escapeOrderHtml(order.order_number)}</p>
      <p><strong>Customer:</strong> ${escapeOrderHtml(order.customer_name)}<br><strong>Phone:</strong> ${escapeOrderHtml(order.customer_phone)}<br><strong>Email:</strong> ${escapeOrderHtml(order.customer_email || 'Not provided')}</p>
      <p><strong>Fulfilment:</strong> ${escapeOrderHtml(order.order_type)}<br><strong>Address:</strong> ${escapeOrderHtml(order.delivery_address || 'Collection')}<br><strong>Payment:</strong> ${escapeOrderHtml(order.payment_method)} / ${escapeOrderHtml(order.payment_status)}</p>
      <table border="1" cellspacing="0" cellpadding="8" style="border-collapse:collapse;width:100%"><tr><th>Product</th><th>Pack</th><th>Qty</th><th>Unit price</th></tr>${rows}</table>
      <p>Delivery: ${money(order.delivery_fee)}<br><strong>Total: ${money(order.total_amount)}</strong></p>
      <p><strong>Notes:</strong> ${escapeOrderHtml(order.customer_notes || 'None')}</p>
      <p>Process this order in the existing Orders Dashboard.</p></div>`;
    const { error } = await resend.emails.send({
      from: 'The Snack Merchant <orders@thesnackmerchant.co.za>',
      to: ['gideon@thesnackmerchant.co.za'],
      subject: `NEW NOVEMBER CLEARANCE ORDER - ${order.order_number}`,
      html
    });
    if (error) throw new Error(error.message || 'Resend email rejected');
    console.log('CLEARANCE EMAIL SENT:', order.order_number);
  } catch (err) {
    console.error('CLEARANCE ORDER EMAIL ERROR:', err);
  }
}

const app = express();
app.locals.notifyClearanceOrder = notifyNewClearanceOrder;

// ================= DATABASE =================

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    })
  : new Pool({
      user: process.env.DB_USER,
      host: process.env.DB_HOST,
      database: process.env.DB_NAME,
      password: process.env.DB_PASSWORD,
      port: process.env.DB_PORT,
      ssl:
        process.env.DB_HOST === "127.0.0.1" ||
        process.env.DB_HOST === "localhost"
          ? false
          : { rejectUnauthorized: false },
    });

// =====================================================
// PUDO DELIVERY REVENUE — READ ONLY FINANCIAL REPORT
// =====================================================

app.get("/api/reports/pudo-delivery-revenue", async (req, res) => {
  try {
    const configured = process.env.CUSTOMER_STOCK_INTEGRATION_SECRET;
    const provided = req.get("x-customer-stock-secret");

    if (!configured || !provided) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const a = Buffer.from(provided, "utf8");
    const b = Buffer.from(configured, "utf8");

    if (
      a.length !== b.length ||
      !crypto.timingSafeEqual(a, b)
    ) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const { dateFrom, dateTo } = req.query;

    if (
      (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
      (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
      (dateFrom && dateTo && dateFrom > dateTo)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid date range",
      });
    }

    const result = await pool.query(
      `
      SELECT
        order_number,
        created_at,
        order_type,
        payment_status,
        order_status,
        delivery_fee
      FROM public.orders
      WHERE order_type = 'Delivery'
        AND payment_status = 'Paid'
        AND COALESCE(order_status, '') <> 'Cancelled'
        AND ($1::date IS NULL OR created_at >= $1::date)
        AND ($2::date IS NULL OR created_at < $2::date + INTERVAL '1 day')
      ORDER BY created_at DESC
      `,
      [dateFrom || null, dateTo || null]
    );

    const orders = result.rows.map((order) => ({
      order_number: order.order_number,
      date: order.created_at,
      delivery_fee: Number(order.delivery_fee || 0),
    }));

    const totalRevenue = orders.reduce(
      (sum, order) => sum + order.delivery_fee,
      0
    );

    return res.json({
      success: true,
      read_only: true,
      report: "PUDO Delivery Revenue",
      filters: {
        dateFrom: dateFrom || null,
        dateTo: dateTo || null,
      },
      summary: {
        delivery_orders: orders.length,
        delivery_revenue: totalRevenue,
      },
      orders,
    });
  } catch (error) {
    console.error("PUDO delivery revenue report error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve PUDO delivery revenue",
    });
  }
});

// ================= MIDDLEWARE =================

app.use(cors({
  origin: true,
  credentials: true,
}));

app.use(cookieParser());

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
// =====================================================
// STOCK CONTROL 3.0 — SERVER-TO-SERVER CONNECTION
// =====================================================

const STOCK_CONTROL_API_URL = (
  process.env.STOCK_CONTROL_API_URL || ""
).replace(/\/+$/, "");

const CUSTOMER_STOCK_INTEGRATION_SECRET =
  process.env.CUSTOMER_STOCK_INTEGRATION_SECRET || "";

// Public catalogue requests share a short-lived snapshot so each visitor does
// not trigger a separate Stock Control API request. Payment/stock sync still
// calls fetchMainStockAvailability directly and always requests fresh stock.
const CATALOGUE_STOCK_CACHE_MS = 30000;
const CATALOGUE_STOCK_429_BACKOFF_MS = 60000;

let catalogueStockSnapshot = null;
let catalogueStockExpiresAt = 0;
let catalogueStockPending = null;
let catalogueStockRetryAfter = 0;

async function fetchCatalogueStockAvailability() {
  const now = Date.now();

  // Reuse verified stock during the normal cache period.
  if (catalogueStockSnapshot && now < catalogueStockExpiresAt) {
    return catalogueStockSnapshot;
  }

  // Do not repeatedly contact Stock Control during a rate-limit cooldown.
  if (now < catalogueStockRetryAfter) {
    throw new Error(
      "Stock Control catalogue availability is temporarily rate limited"
    );
  }

  // Multiple simultaneous visitors share one stock request.
  if (catalogueStockPending) {
    return catalogueStockPending;
  }

  catalogueStockPending = (async () => {
    try {
      const data = await fetchMainStockAvailability();

      catalogueStockSnapshot = data;
      catalogueStockExpiresAt =
        Date.now() + CATALOGUE_STOCK_CACHE_MS;

      catalogueStockRetryAfter = 0;

      return data;
    } catch (error) {
      if (error.message.includes("429")) {
        catalogueStockRetryAfter =
          Date.now() + CATALOGUE_STOCK_429_BACKOFF_MS;
      }

      // Never return stale quantities as verified stock.
      throw error;
    }
  })();

  try {
    return await catalogueStockPending;
  } finally {
    catalogueStockPending = null;
  }
}



async function fetchMainStockAvailability() {
  if (
    !STOCK_CONTROL_API_URL ||
    !CUSTOMER_STOCK_INTEGRATION_SECRET
  ) {
    throw new Error("Stock Control integration is not configured");
  }

  const response = await fetch(
    `${STOCK_CONTROL_API_URL}/api/customer-stock-availability`,
    {
      method: "GET",
      headers: {
        "x-customer-stock-secret":
          CUSTOMER_STOCK_INTEGRATION_SECRET,
      },
      signal: AbortSignal.timeout(10000),
    }
  );

  if (!response.ok) {
  const responseText = (await response.text()).slice(0, 500);

  console.error("Stock Control availability failure:", {
    status: response.status,
    retryAfter: response.headers.get("retry-after"),
    contentType: response.headers.get("content-type"),
    server: response.headers.get("server"),
    responseBody: responseText,
  });

  throw new Error(
    `Stock Control availability request failed: ${response.status}`
  );
}

  const data = await response.json();

  if (!data.success || !Array.isArray(data.items)) {
    throw new Error("Invalid Stock Control availability response");
  }

  return data;
}
// =====================================================
// CUSTOMER APP - STOCK CONTROL PRODUCT MAPPING
// =====================================================

const CUSTOMER_STOCK_PRODUCT_MAPPING = {
  CNL02: {
    Flakes: "TSM02",
    Ground: "TSM02-1",
    Slivered: "TSM02-2",
  },
  CNL03: {
    Sprinkles: "TSM03",
    Nibs: "TSM03-1",
  },
  CNL08: {
    Raw: "TSM08",
    Salted: "TSM08-1",
    "Peri-Peri": "TSM08-2",
  },
  CNL24: {
    Raw: "TSM24",
    Salted: "TSM24-1",
    "Peri-Peri": "TSM24-2",
  },
  CNL25: {
    BBQ: "TSM25",
    "Tomato Chilli": "TSM25-1",
  },
  CNL26: {
    Salted: "TSM26",
    "Peri-Peri": "TSM26-1",
  },
  CNL116: {
    Plain: "TSM116",
    "Spring Onion": "TSM116-1",
  },
  CNL117: {
    Plain: "TSM117",
    Hot: "TSM117-1",
  },
};

function resolveCustomerStockProductCode(item) {
  const code = String(item.code || "").trim().toUpperCase();
  const option = String(item.option || "").trim();

  const mapping = CUSTOMER_STOCK_PRODUCT_MAPPING[code];

  if (mapping) {
    return mapping[option] || null;
  }

  return code.replace(/^CNL/, "TSM");
}
// =====================================================
// CUSTOMER APP - STOCK CONTROL VARIANT MATCHING
// =====================================================

function normalizeCustomerPackSize(value, unit) {
  if (unit === undefined) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "");
  }

  return `${value}${unit}`.toLowerCase().replace(/\s+/g, "");
}

function matchCustomerStockVariant(item, stockItems) {
    // November Specials carry their exact approved Stock Control variant.
  // Never try to identify these products by name.
  if (item.isNovemberSpecial) {
    const expectedVariantId = NOVEMBER_SPECIAL_VARIANTS[Number(item.clearanceProductId)];
    if (!expectedVariantId || String(item.stock_variant_id) !== expectedVariantId) {
      throw new Error("Invalid November Specials stock variant mapping");
    }
    return stockItems.find(row => String(row.variant_id) === expectedVariantId) || null;
  }
  // Only Specials may supply an authoritative stock variant ID.
  const productCode = resolveCustomerStockProductCode(item);

  if (!productCode) return null;

  const customerSize = normalizeCustomerPackSize(item.size);

  return (
    stockItems.find((stockItem) => {
      return (
        String(stockItem.product_code || "").toUpperCase() ===
          productCode &&
        normalizeCustomerPackSize(
          stockItem.pack_size_value,
          stockItem.pack_size_unit
        ) === customerSize
      );
    }) || null
  );
}
// =====================================================
// CUSTOMER APP - STOCK FULFILMENT CLASSIFICATION
// =====================================================

function classifyCustomerOrderStock(orderItems, stockItems) {
  const available = new Map();

  for (const stockItem of stockItems) {
    available.set(
      stockItem.variant_id,
      Number(stockItem.quantity_on_hand || 0)
    );
  }

  const stockedItems = [];
  const reviewItems = [];
  const supplierItems = [];

  for (const item of orderItems) {
    const variant = matchCustomerStockVariant(item, stockItems);
    const quantity = Number(item.qty);

    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new Error("Invalid customer order quantity");
    }

    if (!variant || !variant.is_active) {
      // A reserved November Special must never silently become a supplier order.
      if (item.isNovemberSpecial === true) {
        throw new Error('Reserved November Special is missing from active MAIN stock. Manual reconciliation required.');
      }
      supplierItems.push(item);
      continue;
    }

    const remaining = available.get(variant.variant_id) || 0;

    if (remaining < quantity) {
      // Do not partially process a paid mixed order while leaving a Special undeducted.
      if (item.isNovemberSpecial === true) {
        throw new Error('Insufficient MAIN stock to process reserved November Special. Manual reconciliation required.');
      }
      reviewItems.push({
        ...item,
        stock_variant_id: variant.variant_id,
        quantity_available: remaining,
      });
      continue;
    }

    available.set(variant.variant_id, remaining - quantity);

    stockedItems.push({
      ...item,
      stock_variant_id: variant.variant_id,
    });
  }

  return {
    stockedItems,
    reviewItems,
    supplierItems,
  };
}
// =====================================================
// CUSTOMER APP — STOCK CONTROL SALES REQUEST HELPER
// =====================================================

async function sendStockControlSalesRequest(endpoint, payload) {
  if (
    !STOCK_CONTROL_API_URL ||
    !CUSTOMER_STOCK_INTEGRATION_SECRET
  ) {
    throw new Error(
      "Stock Control sales integration is not configured"
    );
  }

  const response = await fetch(
    `${STOCK_CONTROL_API_URL}${endpoint}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-customer-stock-secret":
          CUSTOMER_STOCK_INTEGRATION_SECRET,
      },
      body: JSON.stringify(payload || {}),
      signal: AbortSignal.timeout(15000),
    }
  );

  const result = await response.json().catch(() => ({}));

  if (!response.ok || !result.success) {
    throw new Error(
      result.message ||
      `Stock Control request failed: ${response.status}`
    );
  }

  return result;
}
// =====================================================
// CUSTOMER APP - STOCK SYNC STATUS TRACKING
// =====================================================
// =====================================================
// CUSTOMER APP - STOCK CONTROL SALE RECOVERY LOOKUP
// =====================================================

async function findExistingCustomerStockSale(orderNumber) {
  if (
    !STOCK_CONTROL_API_URL ||
    !CUSTOMER_STOCK_INTEGRATION_SECRET
  ) {
    throw new Error(
      "Stock Control sales integration is not configured"
    );
  }

  const response = await fetch(
    `${STOCK_CONTROL_API_URL}/api/sales/by-number/${encodeURIComponent(orderNumber)}`,
    {
      method: "GET",
      headers: {
        "x-customer-stock-secret":
          CUSTOMER_STOCK_INTEGRATION_SECRET,
      },
      signal: AbortSignal.timeout(10000),
    }
  );

  const result = await response.json().catch(() => ({}));

  if (!response.ok || !result.success) {
    throw new Error(
      result.message ||
      `Stock Control sale lookup failed: ${response.status}`
    );
  }

  return result.found ? result.sale : null;
}
async function updateCustomerStockSyncStatus(
  orderNumber,
  status,
  notes = null
) {
  const result = await pool.query(
    `
    UPDATE public.orders
    SET
      stock_sync_status = $2,
      stock_sync_notes = $3,
      stock_synced_at = CASE
        WHEN $2 = 'PROCESSED' THEN NOW()
        ELSE stock_synced_at
      END,
      updated_at = NOW()
    WHERE order_number = $1
    RETURNING id
    `,
    [orderNumber, status, notes]
  );

  if (result.rowCount !== 1) {
    throw new Error(
      `Unable to update stock sync status for order ${orderNumber}`
    );
  }
}
// =====================================================
// CUSTOMER APP - PAID ORDER STOCK SYNCHRONISATION
// =====================================================

// CUSTOMER STOCK COMPLETENESS GUARD START
function customerStockCompleteness(orderNumber, sale, expected, requireProcessed) {
  if (!sale || sale.sale_number !== orderNumber || sale.external_reference !== orderNumber ||
      sale.sales_source_id !== "27fcc1b2-d3b8-421b-a70d-2defe3a71f62" ||
      sale.location_id !== "0c252377-005c-4c60-ac2a-6020309d6fea" ||
      sale.sale_status !== "COMPLETED" || sale.payment_status !== "PAID" ||
      !Array.isArray(sale.reconciliation_items)) {
    return { complete: false, reason: "Sale identity, status or reconciliation detail unavailable", missing: [] };
  }
  const cents = value => value == null || value === "" || !Number.isFinite(Number(value)) || Number(value) < 0 ? NaN : Math.round(Number(value) * 100);
  const planned = new Map();
  let total = 0;
  for (const item of expected) {
    const ref = String(item.external_item_reference || "");
    const qty = Number(item.quantity), price = cents(item.unit_price);
    if (!ref || planned.has(ref) || !Number.isSafeInteger(qty) || qty <= 0 || !Number.isSafeInteger(price))
      return { complete: false, reason: "Invalid or duplicate expected line", missing: [] };
    planned.set(ref, {qty, price, variant: item.variant_id}); total += qty * price;
  }
  if (!planned.size) return {complete:false, reason:"No expected products", missing:[]};
  const seen = new Set();
  const problems = [];
  for (const item of sale.reconciliation_items) {
    const ref = String(item.external_item_reference || ""), want = planned.get(ref);
    if (!want || seen.has(ref)) problems.push(`Unexpected or duplicate line: ${ref}`);
    else if (Number(item.quantity) !== want.qty || cents(item.unit_price) !== want.price ||
        cents(item.line_total) !== want.qty * want.price ||
        (want.variant && String(item.variant_id) !== String(want.variant))) problems.push(`Line mismatch: ${ref}`);
    if (requireProcessed && (item.processing_status !== "PROCESSED" || !item.stock_movement_id)) problems.push(`Stock not confirmed: ${ref}`);
    seen.add(ref);
  }
  const missing = [...planned.keys()].filter(ref => !seen.has(ref));
  if (missing.length) problems.push("Missing order products");
  if (cents(sale.total_amount) !== total) problems.push("Sale total mismatch");
  return {complete:problems.length === 0, reason:problems.join("; "), missing};
}
function expectedCustomerStockLines(items) {
  return items.map(item => ({
    external_item_reference: item.isNovemberSpecial ? `CLEARANCE-${item.clearanceProductId}` : String(item.id || ""),
    quantity: Number(item.qty), unit_price: item.price
  }));
}
// CUSTOMER STOCK COMPLETENESS GUARD END

// Phase 4B: only explicitly evidenced physical-stock omissions may be recovered.
function customerRecoveryManifest(orderItems, sale, notes, stockItems) {
  if (orderItems.some(i => i.isNovemberSpecial) || !Array.isArray(sale?.reconciliation_items)) return null;
  if (!Array.isArray(notes?.reviewItems) || !Array.isArray(notes?.supplierItems) || notes.supplierItems.length) return null;
  const seen = new Map();
  for (const row of sale.reconciliation_items) {
    if (!row.external_item_reference || seen.has(row.external_item_reference)) return null;
    seen.set(row.external_item_reference,row);
  }
  const review = new Map();
  for (const row of notes.reviewItems) {
    if (!row.id || review.has(String(row.id))) return null;
    review.set(String(row.id),row);
  }
  const result = [];
  const refs = new Set();
  for (const item of orderItems) {
    const ref = String(item.id || "");
    if (!ref || refs.has(ref)) return null;
    refs.add(ref);
    const existing = seen.get(ref), omitted = review.get(ref);
    const variant = matchCustomerStockVariant(item,stockItems);
    if (!variant || (!existing && (!variant.is_active || !omitted || omitted.stock_variant_id !== variant.variant_id || Number(omitted.qty) !== Number(item.qty) || Number(omitted.price) !== Number(item.price)))) return null;
    if (!Number.isSafeInteger(Number(item.qty)) || Number(item.qty) <= 0 || item.price == null || !Number.isFinite(Number(item.price)) || Number(item.price) < 0) return null;
    if (existing && existing.variant_id !== variant.variant_id) return null;
    result.push({external_item_reference:ref,variant_id:variant.variant_id,quantity:Number(item.qty),unit_price:Number(item.price)});
  }
  if ([...seen.keys()].some(ref=>!refs.has(ref)) || [...review.keys()].some(ref=>!refs.has(ref))) return null;
  return result;
}
function customerRecoveryNotes(order) {
  try { const n=typeof order.stock_sync_notes === "object" ? order.stock_sync_notes : JSON.parse(order.stock_sync_notes || "{}"); return n && typeof n === "object" && !Array.isArray(n) ? n : {}; }
  catch (_) {return {};}
}
// Serialize normal customer sync entry points across backend instances.
let activeCustomerStockSyncs = 0;
async function syncPaidCustomerOrderToStockControl(order) {
  const number=String(order.order_number || "").trim();
  if (!number) throw new Error("Customer order number is missing");
  const busy=()=>({success:false,status:"IN_PROGRESS",requiresReview:true,error:"Stock synchronization is already running or busy. Refresh the order and retry if necessary."});
  if (activeCustomerStockSyncs >= 3) return busy();
  activeCustomerStockSyncs++;
  let lock, releaseError;
  try {
    lock=await pool.connect();
    await lock.query("BEGIN");
    const acquired=await lock.query("SELECT pg_try_advisory_xact_lock(hashtextextended($1, 41604)) AS acquired",[number]);
    if (acquired.rows[0]?.acquired !== true) return busy();
    const fresh=(await lock.query("SELECT * FROM public.orders WHERE order_number=$1",[number])).rows[0];
    if (!fresh || fresh.payment_status !== "Paid" || /cancelled|expired/i.test(String(fresh.order_status))) throw new Error("Order is not eligible for stock synchronization");
    if (["PROCESSED","SUPPLIER_FULFILMENT"].includes(fresh.stock_sync_status)) return {success:true,status:fresh.stock_sync_status,alreadySynced:true};
    return await syncPaidCustomerOrderToStockControlUnlocked(fresh);
  } finally {
    if (lock) {
      try {await lock.query("ROLLBACK");} catch(e){releaseError=e;}
      lock.release(releaseError);
    }
    activeCustomerStockSyncs--;
  }
}

async function syncPaidCustomerOrderToStockControlUnlocked(order) {
  const orderNumber = String(order.order_number || "").trim();

      if (!orderNumber) {
    throw new Error("Customer order number is missing");
  }

  // November Specials use their own dedicated stock synchronization.
  // Never process these orders through the normal customer sales engine.
  if (orderNumber.startsWith("SM-CL-")) {
    throw new Error(
      "November Specials orders must use their dedicated stock synchronization"
    );
  }

  if (order.payment_status !== "Paid") {
    throw new Error("Only paid customer orders can be synchronised");
  }

  try {
    const orderItems = typeof order.items === "string" ? JSON.parse(order.items) : order.items;
    if (!Array.isArray(orderItems) || orderItems.length === 0) {
      throw new Error("Customer order contains no valid items");
    }
    const expected = expectedCustomerStockLines(orderItems);
    const flagReview = async (sale, check, extra = {}) => {
      const latest=(await pool.query("SELECT stock_sync_notes FROM public.orders WHERE order_number=$1",[orderNumber])).rows[0];
      const previous=customerRecoveryNotes(latest || order);
      await updateCustomerStockSyncStatus(orderNumber, "MANUAL_REVIEW", JSON.stringify({
        ...previous, ...extra, stockSaleId: sale?.id || null, reconciliation: check
      }));
      return {success:true, status:"MANUAL_REVIEW", requiresReview:true, reason:check.reason};
    };
    // Never resume or certify a partial, unrelated or unverified sale.
    const existingSale = await findExistingCustomerStockSale(orderNumber);
    if (existingSale) {
      const before = customerStockCompleteness(orderNumber, existingSale, expected, false);
      const already = customerStockCompleteness(orderNumber, existingSale, expected, true);
      if (!already.complete) {
        if (!/^SM-[0-9]+(-[0-9a-f]{16})?$/.test(orderNumber) || orderItems.some(i=>i.isNovemberSpecial)) {
          if (!before.complete) return await flagReview(existingSale,before);
          await sendStockControlSalesRequest(`/api/sales/${existingSale.id}/process`, {});
        } else {
          const notes=customerRecoveryNotes(order);
          // Existing complete manifests can safely resume pending items; missing
          // lines require recorded review evidence, never inferred supplier stock.
          const allReferencesPresent=expected.every(item=>existingSale.reconciliation_items?.some(row=>row.external_item_reference===item.external_item_reference));
          const evidence=allReferencesPresent ? {...notes,reviewItems:notes.reviewItems || [],supplierItems:notes.supplierItems || []} : notes;
          const availability=await fetchMainStockAvailability();
          const manifest=customerRecoveryManifest(orderItems,existingSale,evidence,availability.items);
          if (!manifest) return await flagReview(existingSale,{...before,reason:"Physical-stock intent cannot be verified; supplier or unmatched items require review"});
          try {await sendStockControlSalesRequest(`/api/sales/${existingSale.id}/customer-recover`,{orderNumber,items:manifest});}
          catch(error){return await flagReview(existingSale,{...already,reason:error.message});}
        }
      }
      const verified = await findExistingCustomerStockSale(orderNumber);
      const after = customerStockCompleteness(orderNumber, verified, expected, true);
      if (!after.complete || verified.id !== existingSale.id) return await flagReview(existingSale, after.complete ? {complete:false,reason:"Sale ID changed",missing:[]} : after);
      await updateCustomerStockSyncStatus(orderNumber, "PROCESSED", JSON.stringify({stockSaleId:verified.id, recovered:true, reconciliation:after}));
      return {success:true, status:"PROCESSED", resumed:true};
    }

    const previousNotes=customerRecoveryNotes(order);
    if (previousNotes.stockSaleId || (Array.isArray(previousNotes.supplierItems) && previousNotes.supplierItems.length)) {
      return await flagReview(null,{complete:false,reason:"Previous stock sale or supplier commitment requires verification before creating a sale",missing:[]},{stockSaleId:previousNotes.stockSaleId || null});
    }
    const availability = await fetchMainStockAvailability();

    // Mixed checkout reservations must be represented by their corresponding
    // saved order lines; never silently process an incomplete paid order.
    if (orderItems.some(item => item.isNovemberSpecial === true)) {
      const reservedRows = await pool.query(`SELECT clearance_product_id, SUM(quantity)::integer AS qty
        FROM public.clearance_reservations WHERE order_id = $1 AND status = 'CONFIRMED'
        GROUP BY clearance_product_id`, [order.id]);
      const ordered = new Map();
      for (const item of orderItems.filter(item => item.isNovemberSpecial === true)) {
        const id = Number(item.clearanceProductId);
        ordered.set(id, (ordered.get(id) || 0) + Number(item.qty));
      }
      if (reservedRows.rows.length !== ordered.size || reservedRows.rows.some(row =>
        ordered.get(Number(row.clearance_product_id)) !== Number(row.qty))) {
        throw new Error('Confirmed November Specials reservations do not match the paid order.');
      }
    }

    const classification = classifyCustomerOrderStock(
      orderItems,
      availability.items
    );

    const {
      stockedItems,
      reviewItems,
      supplierItems,
    } = classification;

    if (supplierItems.length && [...(previousNotes.reviewItems || []),...(previousNotes.physicalItems || [])].some(i=>supplierItems.some(x=>String(x.id)===String(i.id)))) {
      return await flagReview(null,{complete:false,reason:"Previously classified physical stock cannot be converted to supplier fulfilment automatically",missing:[]});
    }
    // No physical MAIN stock needs to be deducted.
    if (stockedItems.length === 0) {
      const status =
        reviewItems.length > 0
          ? "MANUAL_REVIEW"
          : "SUPPLIER_FULFILMENT";

      await updateCustomerStockSyncStatus(
        orderNumber,
        status,
        JSON.stringify({
          reviewItems,
          supplierItems,
        })
      );

      return { success: true, status };
    }

    const saleItems = stockedItems.map((item) => {
      const unitPrice = Number(item.price);
      const originalPrice = Number(
        item.originalPrice ?? item.price
      );

      const discountPercent =
        item.isNovemberSpecial
          ? Number(
              ((originalPrice - unitPrice) / originalPrice * 100)
                .toFixed(6)
            )
          : 0;

      const discountAmount =
        item.isNovemberSpecial
          ? Number(
              (originalPrice * discountPercent / 100).toFixed(2)
            )
          : 0;

      return {
        variant_id: item.stock_variant_id,
        quantity: Number(item.qty),
        unit_price: unitPrice,
        original_unit_price: originalPrice,
        discount_percent: discountPercent,
        discount_amount: discountAmount,
        external_item_reference: item.isNovemberSpecial
          ? `CLEARANCE-${item.clearanceProductId}`
          : String(item.id || ""),
      };
    });

    // Store classification and first sale time before any external write.
    const phase4SoldAt=Number.isFinite(Date.parse(previousNotes.phase4SoldAt)) ? previousNotes.phase4SoldAt : new Date().toISOString();
    await updateCustomerStockSyncStatus(orderNumber,"MANUAL_REVIEW",JSON.stringify({reviewItems,supplierItems,physicalItems:stockedItems,phase4Classification:true,phase4SoldAt}));
    let created;

try {
  if (/^SM-[0-9]+(-[0-9a-f]{16})?$/.test(orderNumber) && !orderItems.some(i=>i.isNovemberSpecial)) {
    created=await sendStockControlSalesRequest("/api/sales/customer-create",{orderNumber,paymentMethod:String(order.payment_method || "").startsWith("EFT") ? "EFT" : "PayFast",items:saleItems,soldAt:phase4SoldAt});
  } else created = await sendStockControlSalesRequest(
    "/api/sales",
    {
        sale_number: orderNumber,
        sales_channel: "ONLINE",
        sales_channel_id:
          "438a2b69-0be0-49d6-9e01-fa4b23104ab2",
        sales_source_id:
          "27fcc1b2-d3b8-421b-a70d-2defe3a71f62",
        location_id:
          "0c252377-005c-4c60-ac2a-6020309d6fea",
        external_reference: orderNumber,
        customer_reference: orderNumber,
        sale_status: "COMPLETED",
        payment_method: String(order.payment_method || "").startsWith("EFT")
          ? "EFT"
          : "PayFast",
        payment_status: "PAID",
        commission_rate: 0,
        items: saleItems,
      }
      );
} catch (createError) {
  const recoveredSale =
    await findExistingCustomerStockSale(orderNumber);

  if (!recoveredSale) {
    throw createError;
  }

  created = { sale: recoveredSale };
}

    // Verify the persisted header and all intended lines before processing,
    // including the duplicate-create / lost-response recovery path.
    const persisted = await findExistingCustomerStockSale(orderNumber);
    const before = customerStockCompleteness(orderNumber, persisted, saleItems, false);
    if (!before.complete || persisted.id !== created.sale.id) return await flagReview(persisted || created.sale, before.complete ? {complete:false,reason:"Sale ID changed",missing:[]} : before, {reviewItems,supplierItems});
    const already = customerStockCompleteness(orderNumber, persisted, saleItems, true);
    if (!already.complete) {
      if (/^SM-[0-9]+(-[0-9a-f]{16})?$/.test(orderNumber) && !orderItems.some(i=>i.isNovemberSpecial)) {
        await sendStockControlSalesRequest(`/api/sales/${created.sale.id}/customer-recover`,{orderNumber,items:saleItems});
      } else {
        await sendStockControlSalesRequest(`/api/sales/${created.sale.id}/process`, {});
      }
    }
    const verified = await findExistingCustomerStockSale(orderNumber);
    const processed = customerStockCompleteness(orderNumber, verified, saleItems, true);
    if (!processed.complete || verified.id !== created.sale.id) return await flagReview(verified || created.sale, processed.complete ? {complete:false,reason:"Sale ID changed",missing:[]} : processed, {reviewItems,supplierItems});
    const complete = customerStockCompleteness(orderNumber, verified, expected, true);
    if (!complete.complete) {
      if (/^SM-[0-9]+(-[0-9a-f]{16})?$/.test(orderNumber) && !orderItems.some(i=>i.isNovemberSpecial) && reviewItems.length && !supplierItems.length) {
        const freshAvailability=await fetchMainStockAvailability();
        const manifest=customerRecoveryManifest(orderItems,verified,{reviewItems,supplierItems},freshAvailability.items);
        if (manifest) {
          try {
            await sendStockControlSalesRequest(`/api/sales/${verified.id}/customer-recover`,{orderNumber,items:manifest});
            const recovered=await findExistingCustomerStockSale(orderNumber);
            const finalCheck=customerStockCompleteness(orderNumber,recovered,manifest,true);
            if (finalCheck.complete && recovered.id===verified.id) {
              await updateCustomerStockSyncStatus(orderNumber,"PROCESSED",JSON.stringify({reviewItems:[],supplierItems:[],stockSaleId:recovered.id,reconciliation:finalCheck,recovered:true}));
              return {success:true,status:"PROCESSED",recovered:true};
            }
          } catch(error) {return await flagReview(verified,{...complete,reason:error.message},{reviewItems,supplierItems});}
        }
      }
      return await flagReview(verified, complete, {reviewItems,supplierItems});
    }
    await updateCustomerStockSyncStatus(orderNumber, "PROCESSED", JSON.stringify({reviewItems,supplierItems,stockSaleId:verified.id,reconciliation:complete}));
    return {success:true,status:"PROCESSED"};
  } catch (error) {
    const latest=(await pool.query("SELECT stock_sync_notes FROM public.orders WHERE order_number=$1",[orderNumber])).rows[0];
    await updateCustomerStockSyncStatus(orderNumber,"SYNC_FAILED",JSON.stringify({...customerRecoveryNotes(latest || order),error:error.message}));
    throw error;
  }
}
// =====================================================
// NOVEMBER SPECIALS — VERIFIED PAID ORDER STOCK SYNC
// =====================================================
// Fixed mapping for the ten approved NOV2026-30 products. Fail closed if
// the catalogue changes; never infer a stock variant from a product name.
const NOVEMBER_SPECIAL_VARIANTS = Object.freeze({
  1: "b3785ee0-0ef2-4035-99a9-690292c8e392",
  2: "e068a584-e906-40f4-9ff0-8e28be16a27f",
  3: "2633e7cc-ba98-4ee2-938e-baba9556cf5b",
  4: "eba0e514-14be-447e-9d75-f89262895b81",
  5: "edf37286-4c93-48f2-8ecf-ffa77ee1289a",
  6: "9902984f-b9d9-499b-9b5f-6031c851199f",
  7: "aaba69f9-f39a-4389-ab67-9742a3f670a0",
  8: "f457a87e-35eb-4ed0-a4f6-d07792de9427",
  9: "19d63ae9-8a3d-4a67-8d8e-b2e14c8e84c0",
  10: "f90f2f7f-dec0-4c0e-8631-7b0576ebd7bb",
});

async function syncPaidNovemberSpecialOrder(orderId) {
  const { rows } = await pool.query(`
    SELECT o.id, o.order_number, o.items, o.payment_method,
           o.payment_status, o.stock_sync_status
    FROM public.orders o
    WHERE o.id = $1 AND o.order_number LIKE 'SM-CL-%'
      AND o.payment_status = 'Paid'
      AND EXISTS (
        SELECT 1 FROM public.clearance_reservations r
        WHERE r.order_id = o.id AND r.status = 'CONFIRMED'
      )`, [orderId]);
  const order = rows[0];
  if (!order) throw new Error('Paid, confirmed November Specials order not found');
  if (order.stock_sync_status === 'PROCESSED') return { success: true, alreadyProcessed: true };

  const items = typeof order.items === 'string' ? JSON.parse(order.items) : order.items;
  if (!Array.isArray(items) || items.length === 0) throw new Error('November Specials order has no items');

  try {
    const existingSale = await findExistingCustomerStockSale(order.order_number);
    if (existingSale) {
      await sendStockControlSalesRequest(`/api/sales/${existingSale.id}/process`, {});
      await updateCustomerStockSyncStatus(order.order_number, 'PROCESSED',
        JSON.stringify({ stockSaleId: existingSale.id, recovered: true }));
      return { success: true, recovered: true };
    }

    const ids = items.map(i => Number(i.clearanceProductId));
    if (ids.some(id => !Number.isSafeInteger(id) || !NOVEMBER_SPECIAL_VARIANTS[id])) {
      throw new Error('Unknown November Specials product mapping; manual review required');
    }
    const catalogue = await pool.query(`
      SELECT id, product_name, pack_size, retail_price, promotional_price
      FROM public.clearance_products
      WHERE promotion_code = 'NOV2026-30' AND id = ANY($1::bigint[])`, [ids]);
    const byId = new Map(catalogue.rows.map(r => [Number(r.id), r]));
    const saleItems = items.map(item => {
      const id = Number(item.clearanceProductId);
      const product = byId.get(id);
      const qty = Number(item.qty);
      const price = Number(item.price);
      if (!product || !Number.isSafeInteger(qty) || qty <= 0 ||
          !Number.isFinite(price) || price < 0 ||
          String(item.name) !== String(product.product_name) ||
          String(item.size) !== String(product.pack_size) ||
          Math.abs(price - Number(product.promotional_price)) > 0.001) {
        throw new Error(`November Specials product ${id} does not match its saved order`);
      }
      const original = Number(product.retail_price);
      if (!Number.isFinite(original) || original <= 0 || price > original) {
        throw new Error(`Invalid November Specials original price for product ${id}`);
      }
      // The sales API independently verifies discount percentage and amount.
      const discountPercent = Number(((original - price) / original * 100).toFixed(6));
      const discountAmount = Number((original * discountPercent / 100).toFixed(2));
      if (Math.abs(Number((original - discountAmount).toFixed(2)) - price) > 0.001) {
        throw new Error(`November Specials discount does not reconcile for product ${id}`);
      }
      return {
        variant_id: NOVEMBER_SPECIAL_VARIANTS[id],
        quantity: qty,
        unit_price: price,
        original_unit_price: original,
        discount_percent: discountPercent,
        discount_amount: discountAmount,
        external_item_reference: `CLEARANCE-${id}`,
      };
    });

    const availability = await fetchMainStockAvailability();
    const stockRows = availability.items || [];
    for (const line of saleItems) {
      const stock = stockRows.find(row => row.variant_id === line.variant_id);
      const required = saleItems.filter(i => i.variant_id === line.variant_id)
        .reduce((sum, i) => sum + i.quantity, 0);
      if (!stock || !stock.is_active || Number(stock.quantity_on_hand) < required) {
        throw new Error(`Insufficient MAIN stock for November Specials variant ${line.variant_id}; manual review required`);
      }
    }

    let sale;
    try {
      const created = await sendStockControlSalesRequest('/api/sales', {
        sale_number: order.order_number,
        sales_channel: 'ONLINE',
        sales_channel_id: '438a2b69-0be0-49d6-9e01-fa4b23104ab2',
        sales_source_id: '27fcc1b2-d3b8-421b-a70d-2defe3a71f62',
        location_id: '0c252377-005c-4c60-ac2a-6020309d6fea',
        external_reference: order.order_number,
        customer_reference: order.order_number,
        sale_status: 'COMPLETED',
        payment_status: 'PAID',
        payment_method: order.payment_method === 'EFT' ? 'EFT' : 'PayFast',
        commission_rate: 0,
        items: saleItems,
      });
      sale = created.sale;
    } catch (createError) {
      sale = await findExistingCustomerStockSale(order.order_number);
      if (!sale) throw createError;
    }
    await sendStockControlSalesRequest(`/api/sales/${sale.id}/process`, {});
    await updateCustomerStockSyncStatus(order.order_number, 'PROCESSED',
      JSON.stringify({ stockSaleId: sale.id, promotionCode: 'NOV2026-30' }));
    return { success: true, stockSaleId: sale.id };
  } catch (err) {
    await updateCustomerStockSyncStatus(order.order_number, 'SYNC_FAILED', err.message);
    throw err;
  }
}
app.locals.syncPaidNovemberSpecialOrder = syncPaidNovemberSpecialOrder;
app.locals.fetchMainStockAvailability = fetchCatalogueStockAvailability;

// =====================================================
// CUSTOMER APP — STOCK AVAILABILITY PROXY
// =====================================================
app.get("/customer-stock-availability", async (req, res) => {
  try {
    const data = await fetchCatalogueStockAvailability();

    return res.json({
      success: true,
      location_code: "MAIN",
      items: data.items,
    });
  } catch (error) {
    console.error("Customer stock availability error:", error.message);

    return res.status(503).json({
      success: false,
      message: "Stock availability is temporarily unavailable",
    });
  }
});
// Administrator authentication endpoints
const { router: adminAuthRouter, requireAdminAuth } = require("./admin-auth");
app.use("/admin-auth", adminAuthRouter);

// ================= UPLOADS FOLDER =================

const uploadsDir = path.join(__dirname, "uploads");

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}

// ================= IMAGE STORAGE =================

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir);
  },

  filename: function (req, file, cb) {
    const uniqueName =
      Date.now() + "-" + file.originalname.replace(/\s/g, "_");

    cb(null, uniqueName);
  },
});

const upload = multer({ storage });

// ================= STATIC IMAGE ACCESS =================

app.use("/uploads", express.static(uploadsDir));

// ================= TEST ROUTE =================

app.get("/", (req, res) => {
  res.json({
    status: "Snack Merchant Backend Running",
  });
});
// ================= VISITOR COOKIE =================

app.get("/visitor", (req, res) => {
  let visitorId = req.cookies.visitor_id;

  if (!visitorId) {
    visitorId = crypto.randomUUID();

    res.cookie("visitor_id", visitorId, {
      maxAge: 365 * 24 * 60 * 60 * 1000, // 1 year
      httpOnly: false,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
  }

  res.json({
    success: true,
    visitorId,
  });
});
// ================= IMAGE UPLOAD ROUTE =================

app.post("/upload", requireAdminAuth, upload.single("image"), async (req, res) => {
  try {
    const { productCode } = req.body;

    if (!req.file) {
      return res.status(400).json({
        error: "No image uploaded",
      });
    }

    if (!productCode) {
      return res.status(400).json({
        error: "Product code is required",
      });
    }

    const imageUrl = `http://localhost:5000/uploads/${req.file.filename}`;

    await pool.query(
      `
      INSERT INTO public.product_images (product_code, image_url)
      VALUES ($1, $2)
      ON CONFLICT (product_code)
      DO UPDATE SET image_url = EXCLUDED.image_url
      `,
      [productCode, imageUrl]
    );

    res.json({
      success: true,
      productCode,
      imageUrl,
    });
  } catch (err) {
    console.error("UPLOAD ERROR:", err);

    res.status(500).json({
      error: "Upload failed",
      details: err.message,
    });
  }
});

// ================= LOAD PRODUCT IMAGES =================

app.get("/product-images", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT product_code, image_url FROM public.product_images"
    );

    const images = {};

    result.rows.forEach((row) => {
      images[row.product_code] = row.image_url;
    });

    res.json(images);
  } catch (err) {
    console.error("LOAD IMAGES ERROR:", err);

    res.status(500).json({
      error: "Failed to load product images",
      details: err.message,
    });
  }
});

// ================= SAVE PRODUCT STOCK STATUS =================

app.post("/product-stock", requireAdminAuth, async (req, res) => {
  try {
    const { productCode, stockStatus } = req.body;

    if (!productCode || !stockStatus) {
      return res.status(400).json({
        error: "Product code and stock status are required",
      });
    }

    await pool.query(
      `
      INSERT INTO public.product_stock (product_code, stock_status, updated_at)
      VALUES ($1, $2, CURRENT_TIMESTAMP)
      ON CONFLICT (product_code)
      DO UPDATE SET
        stock_status = EXCLUDED.stock_status,
        updated_at = CURRENT_TIMESTAMP
      `,
      [productCode, stockStatus]
    );

    res.json({
      success: true,
      productCode,
      stockStatus,
    });
  } catch (err) {
    console.error("SAVE STOCK ERROR:", err);

    res.status(500).json({
      error: "Failed to save stock status",
      details: err.message,
    });
  }
});

// ================= LOAD PRODUCT STOCK STATUS =================

app.get("/product-stock", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT product_code, stock_status FROM public.product_stock"
    );

    const stock = {};

    result.rows.forEach((row) => {
      stock[row.product_code] = row.stock_status;
    });

    res.json(stock);
  } catch (err) {
    console.error("LOAD STOCK ERROR:", err);

    res.status(500).json({
      error: "Failed to load stock status",
      details: err.message,
    });
  }
});

// ================= START SERVER =================
// ================= PRODUCT STOCK ROUTES =================

app.get("/product-stock", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT product_code, stock_status
      FROM public.product_stock
    `);

    const stock = {};

    result.rows.forEach((row) => {
      stock[row.product_code] = row.stock_status;
    });

    res.json(stock);
  } catch (err) {
    console.error("LOAD STOCK ERROR:", err);
    res.status(500).json({
      error: "Failed to load stock",
      details: err.message,
    });
  }
});

app.post("/product-stock", requireAdminAuth, async (req, res) => {
  try {
    const { productCode, stockStatus } = req.body;

    await pool.query(
      `
      INSERT INTO public.product_stock 
        (product_code, stock_status, updated_at)
      VALUES ($1, $2, CURRENT_TIMESTAMP)
      ON CONFLICT (product_code)
      DO UPDATE SET
        stock_status = EXCLUDED.stock_status,
        updated_at = CURRENT_TIMESTAMP
      `,
      [productCode, stockStatus || "In Stock"]
    );

    res.json({ success: true });
  } catch (err) {
    console.error("SAVE STOCK ERROR:", err);
    res.status(500).json({
      error: "Failed to save stock",
      details: err.message,
    });
  }
});

// ================= PRODUCT PRICING ROUTES =================

app.get("/product-pricing", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT pricing_key, wholesale_price
      FROM public.product_pricing
    `);

    const pricing = {};

    result.rows.forEach((row) => {
      pricing[row.pricing_key] = Number(row.wholesale_price);
    });

    res.json(pricing);
  } catch (err) {
    console.error("LOAD PRICING ERROR:", err);
    res.status(500).json({
      error: "Failed to load product pricing",
      details: err.message,
    });
  }
});

app.post("/product-pricing", requireAdminAuth, async (req, res) => {
  try {
    const { key, wholesalePrice } = req.body;

    await pool.query(
      `
      INSERT INTO public.product_pricing
        (pricing_key, wholesale_price, updated_at)
      VALUES ($1, $2, CURRENT_TIMESTAMP)
      ON CONFLICT (pricing_key)
      DO UPDATE SET
        wholesale_price = EXCLUDED.wholesale_price,
        updated_at = CURRENT_TIMESTAMP
      `,
      [key, Number(wholesalePrice)]
    );

    res.json({ success: true });
  } catch (err) {
    console.error("SAVE PRICING ERROR:", err);
    res.status(500).json({
      error: "Failed to save product pricing",
      details: err.message,
    });
  }
});

// Clearance catalogue is isolated from the normal shop and remains inactive until approved.
require('./clearance-routes')(app, pool, requireAdminAuth);
// The Snack Merchant - Quotations Management
require('./quotation-routes')(app, pool, requireAdminAuth, { fetchStockAvailability: fetchMainStockAvailability, resend });
require("./customer-order-amendments").register(app, pool, requireAdminAuth);
require("./customer-cancellation").register(app, pool, requireAdminAuth);
require("./customer-cancellation-settlement").register(app, pool, requireAdminAuth);
require("./customer-credit-routes").register(app, pool, requireAdminAuth, syncPaidCustomerOrderToStockControl);

// ================= LOAD ORDERS =================

app.get("/orders", requireAdminAuth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT o.*,
        EXISTS (SELECT 1 FROM public.clearance_reservations r WHERE r.order_id = o.id) AS is_clearance,
        (SELECT CASE WHEN COUNT(*) = 0 THEN NULL
          WHEN COUNT(DISTINCT r.status) = 1 THEN MIN(r.status)
          ELSE 'MIXED' END
         FROM public.clearance_reservations r WHERE r.order_id = o.id) AS clearance_reservation_status
      FROM public.orders o
      ORDER BY o.created_at DESC
    `);

    res.json(result.rows);
  } catch (err) {
    console.error("LOAD ORDERS ERROR:", err);

    res.status(500).json({
      error: "Failed to load orders",
      details: err.message,
    });
  }
});


// ================= UPDATE ORDER STATUS =================

// Phase 4B: retry stock only; never reconfirm payment or send payment emails.
app.post("/orders/:id/retry-stock-sync", requireAdminAuth, async (req,res) => {
  try {
    const order=(await pool.query("SELECT * FROM public.orders WHERE id=$1",[req.params.id])).rows[0];
    if (!order || order.payment_status !== "Paid" || /cancelled|expired/i.test(String(order.order_status)) || !/^SM-[0-9]+(-[0-9a-f]{16})?$/.test(order.order_number || "") || !(
      ["MANUAL_REVIEW","SYNC_FAILED"].includes(order.stock_sync_status) ||
      (
        Number(order.credit_applied || 0)>0 &&
        !order.stock_sync_status &&
        !!order.checkout_submission_hash
      )
    ))
      return res.status(409).json({success:false,error:"Order is not eligible for stock retry"});
    const items=typeof order.items === "string" ? JSON.parse(order.items) : order.items;
    if (!Array.isArray(items) || items.some(i=>i.isNovemberSpecial)) return res.status(409).json({success:false,error:"Special orders require their existing reconciliation workflow"});
    const stockSync=await syncPaidCustomerOrderToStockControl(order);
    return res.json({success:true,stockSync});
  } catch(err) {return res.status(409).json({success:false,error:err.message || "Stock retry not confirmed"});}
});

app.patch("/orders/:id/status", requireAdminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { paymentStatus, orderStatus } = req.body;

    // November Specials use their own verified reconciliation.
   const clearanceGuard = await pool.query(
  `SELECT 1
   FROM public.orders o
   WHERE o.id = $1
     AND (
       EXISTS (
         SELECT 1
         FROM public.clearance_reservations r
         WHERE r.order_id = o.id
       )
       OR EXISTS (
         SELECT 1
         FROM jsonb_array_elements(o.items::jsonb) AS item
         WHERE item->>'isNovemberSpecial' = 'true'
       )
     )
   LIMIT 1`,
  [id]
);
    if (clearanceGuard.rowCount) {
      const existing = await pool.query('SELECT * FROM public.orders WHERE id = $1', [id]);
      const order = existing.rows[0];
      if (!order || String(order.order_number).startsWith('SM-CL-') ||
          !String(order.payment_method || '').startsWith('EFT')) {
        return res.status(409).json({success:false,error:'Use verified clearance reconciliation for this order.'});
      }
      if (paymentStatus !== 'Paid' || (order.payment_status === 'Paid' && order.stock_sync_status === 'PROCESSED')) {
        return res.status(409).json({success:false,error:'Use verified EFT confirmation for mixed orders.'});
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await app.locals.transitionClearanceReservation(id, 'CONFIRMED', client);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        return res.status(err.status || 409).json({success:false,error:err.message});
      } finally { client.release(); }
      const paid = await pool.query('SELECT * FROM public.orders WHERE id = $1', [id]);
      let stockSync;
      try { stockSync = await syncPaidCustomerOrderToStockControl(paid.rows[0]); }
      catch (err) { stockSync = {success:false,requiresReview:true,error:err.message}; }
      return res.json({success:true,order:paid.rows[0],stockSync});
    }

    // Read the existing order before updating its status.
    const existingResult = await pool.query(
      "SELECT * FROM public.orders WHERE id = $1",
      [id]
    );

    const existingOrder = existingResult.rows[0];

    if (!existingOrder) {
      return res.status(404).json({
        success: false,
        error: "Order not found.",
      });
    }

    let result;
    if(paymentStatus === 'Paid' && orderStatus === 'Paid') {
      try { result={rows:[await require('./customer-admin-payment').confirmManualPayment(pool,id,{revision:req.body?.expectedRevision,total:req.body?.expectedTotal,confirmedCreditCents:req.body?.confirmedCreditCents,confirmedOutstandingCents:req.body?.confirmedOutstandingCents})]}; }
      catch(err){return res.status(err.status||500).json({success:false,error:err.status?err.message:'Manual payment confirmation could not be saved.'});}
    } else if(existingOrder.checkout_submission_hash) {
      return res.status(409).json({success:false,error:'Use the administrative status workflow.'});
    } else {
      result = await pool.query(
        `UPDATE public.orders SET payment_status=COALESCE($1,payment_status),order_status=COALESCE($2,order_status),updated_at=CURRENT_TIMESTAMP WHERE id=$3 RETURNING *`,
        [paymentStatus || null, orderStatus || null, id]
      );
    }

    const updatedOrder = result.rows[0];
    let stockSync = null;

    // Authenticated manual Paid confirmation uses the existing stock engine.
    // Automated PayFast notifications retain their own independent verification.
    const retryReview = paymentStatus === "Paid" && orderStatus === "Paid" && updatedOrder.stock_sync_status === "MANUAL_REVIEW" && /^SM-[0-9]+(-[0-9a-f]{16})?$/.test(updatedOrder.order_number || "") && !((typeof updatedOrder.items === "string" ? JSON.parse(updatedOrder.items) : updatedOrder.items) || []).some(i=>i.isNovemberSpecial);
    if (updatedOrder.payment_status === "Paid" && !retryReview &&
      ["PROCESSED","SUPPLIER_FULFILMENT","MANUAL_REVIEW"].includes(updatedOrder.stock_sync_status)) {
      stockSync = {success:true,status:updatedOrder.stock_sync_status,alreadySynced:true};
    } else if (
      updatedOrder.payment_status === "Paid" &&
      updatedOrder.stock_sync_status !== "PROCESSED" &&
      updatedOrder.stock_sync_status !== "SUPPLIER_FULFILMENT" &&
      (updatedOrder.stock_sync_status !== "MANUAL_REVIEW" || retryReview)
    ) {
      try {
        stockSync = await syncPaidCustomerOrderToStockControl(updatedOrder);
      } catch (syncError) {
        console.error(
          "ADMIN PAID STOCK SYNC FAILED:",
          updatedOrder.order_number,
          syncError
        );

        stockSync = {
          success: false,
          requiresReview: true,
          error: syncError.message,
        };
      }
    }

    return res.json({
      success: true,
      order: updatedOrder,
      stockSync,
    });
  } catch (err) {
    console.error("UPDATE ORDER STATUS ERROR:", err);

    return res.status(500).json({
      success: false,
      error: "Failed to update order status",
      details: err.message,
    });
  }
});
// ================= ADMIN ORDER STATUS ONLY =================
// Administrative status changes only.
// Does NOT change payment status, reservations, stock or sales.

app.patch("/orders/:id/admin-status", requireAdminAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { orderStatus } = req.body || {};

    const allowedStatuses = [
      "New Order",
      "Pending Stock Confirmation",
      "Collection Approved",
      "Converted to PUDO Delivery",
      "Awaiting Payment",
      "Paid",
      "Ready for Collection",
      "Dispatched",
      "Closed",
      "Cancelled",
    ];

    if (
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      !allowedStatuses.includes(orderStatus)
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid order status request.",
      });
    }

    const current = (await pool.query("SELECT * FROM public.orders WHERE id=$1",[id])).rows[0];
    if(current?.checkout_submission_hash) {
      try {
        const service=require('./customer-admin-payment');
        // Only invoke the amount-changing collection workflow when appropriate.
        // Ordinary status changes must not depend on a payment gateway.
        const collectionTransition=current.order_type==='Collection' && current.payment_status!=='Paid' && (
          orderStatus==='Converted to PUDO Delivery' ||
          (orderStatus==='Awaiting Payment' && current.order_status==='Converted to PUDO Delivery') ||
          (orderStatus==='Collection Approved' && current.order_status==='Pending Stock Confirmation' && current.payment_method==='Pending after stock confirmation')
        );
        const order=collectionTransition ? await service.collectionUpdate(pool,id,orderStatus,req.body?.deliveryAddress) : await service.adminStatus(pool,id,orderStatus,req.body||{});
        return res.json({success:true,order});
      } catch(err) {return res.status(err.status||500).json({success:false,error:err.status?err.message:'Order update could not be confirmed.'});}
    }
    const result = await pool.query(
      `
      UPDATE public.orders
      SET order_status = $1,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING id, order_number, order_status
      `,
      [orderStatus, id]
    );

    if (!result.rows.length) {
      return res.status(404).json({
        success: false,
        error: "Order not found.",
      });
    }

    return res.json({
      success: true,
      order: result.rows[0],
    });
  } catch (err) {
    console.error("ADMIN ORDER STATUS ERROR:", err);

    return res.status(500).json({
      success: false,
      error: "Unable to update order status.",
    });
  }
});

// Admin-only initiation for recovery orders. Never expose the checkout secret.
app.post("/orders/:id/admin-payment-link", requireAdminAuth, async (req,res)=>{
  res.set("Cache-Control","no-store");
  if(process.env.CUSTOMER_CHECKOUT_RECOVERY_ENABLED!=="true" || process.env.CUSTOMER_PAYMENT_STATUS_ENABLED!=="true" || process.env.CUSTOMER_PAYFAST_GATEWAY_ENABLED!=="true") return res.status(503).json({success:false,error:"Secure payment is not enabled."});
  try { return res.json(await require("./customer-admin-payment").adminStart(pool,req.params.id,process.env)); }
  catch(err){return res.status(err.status||503).json({success:false,error:err.status?err.message:"Payment initiation uncertain. Reconcile before retrying."});}
});

// ================= CREATE ORDER =================
// Mixed November Specials orders:
// Validate promotional prices and available MAIN stock before saving.
// Create order and promotional reservations in one database transaction.
// Preserve the existing checkout and paid-order Stock Control sync.
// Opt-in recovery foundation. Do not enable until migration and CP 4.2B.2 are accepted.
// CP43A: authenticated-by-checkout-secret status only. No live payment initiation.
// CP43B2: explicit additional release gate; never allocate or issue a link while disabled.
app.post("/orders/checkout-payment-start", async (req,res)=>{
  res.set("Cache-Control","no-store");
  if(process.env.CUSTOMER_CHECKOUT_RECOVERY_ENABLED!=="true" || process.env.CUSTOMER_PAYMENT_STATUS_ENABLED!=="true" || process.env.CUSTOMER_PAYFAST_GATEWAY_ENABLED!=="true")return res.status(503).json({success:false,error:"Secure payment is not enabled."});
  try{
    const status=await require("./customer-payfast-gateway").startPayment(pool,req.body?.checkoutSubmissionToken,process.env);
    if(!status)return res.status(404).json({success:false,error:"Order not found."});
    return res.json({success:true,status});
  }catch(err){return res.status(err.status===400?400:503).json({success:false,error:"Payment could not be confirmed. Check My Orders before paying again."});}
});

app.post("/orders/checkout-payment-status", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (process.env.CUSTOMER_CHECKOUT_RECOVERY_ENABLED !== "true" || process.env.CUSTOMER_PAYMENT_STATUS_ENABLED !== "true")
    return res.status(503).json({success:false,error:"Payment status is not enabled."});
  try {
    const status=await require("./customer-payment-attempt").paymentAttempt(pool,req.body?.checkoutSubmissionToken);
    if(!status)return res.status(404).json({success:false,error:"Order not found."});
    return res.json({success:true,status});
  } catch(err){return res.status(err.status===400?400:503).json({success:false,error:"Payment status unavailable."});}
});

// CP44: optional, read-only email-verified history. Independent release gate.
const {makeHistoryService,postgresStore}=require('./customer-order-history');
function orderHistoryService(){
  return makeHistoryService({store:postgresStore(pool),key:process.env.CUSTOMER_ORDER_HISTORY_SECRET,
    send:async(email,code)=>{
      const {error}=await resend.emails.send({from:'The Snack Merchant <orders@thesnackmerchant.co.za>',to:[email],subject:'Your My Orders verification code',text:`Your verification code is ${code}. It expires in 10 minutes. If you did not request it, ignore this email.`});
      if(error)throw Error('Verification email not delivered');
    }});
}
for(const operation of ['request','verify'])app.post(`/orders/history/${operation}`,async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(process.env.CUSTOMER_ORDER_HISTORY_ENABLED!=='true')return res.status(503).json({success:false,error:'Email verification is not enabled.'});
  try{
    const service=orderHistoryService();
    if(operation==='request'){
      const out=await service.request(req.body?.email);
      if(out.invalid)return res.status(400).json({success:false,error:'Enter a valid email address.'});
      if(out.limited)return res.status(429).json({success:false,error:'Please wait before requesting another code.'});
      return res.json({success:true,challenge:out.challenge});
    }
    const orders=await service.verify(req.body?.email,req.body?.challenge,req.body?.code);
    if(orders===null)return res.status(400).json({success:false,error:'Code invalid, expired or already used. Check the code or request a new one.'});
    return res.json({success:true,orders});
  }catch{return res.status(503).json({success:false,error:'Order history temporarily unavailable.'});}
});

app.post("/orders/recover-checkout", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (process.env.CUSTOMER_CHECKOUT_RECOVERY_ENABLED !== "true") {
    return res.status(503).json({ success: false, error: "Order recovery is not enabled." });
  }
  try {
    const order = await recoverCustomerOrder(pool, req.body?.checkoutSubmissionToken);
    if (!order) return res.status(404).json({ success: false, error: "No saved order found for this submission." });
    return res.json({ success: true, order });
  } catch (err) {
    return res.status(err.status === 400 ? 400 : 503).json({ success: false, error: err.status === 400 ? err.message : "Order recovery is temporarily unavailable." });
  }
});

app.post("/orders", async (req, res) => {
  let orderClient = null;
  try {
    const {
      customerName,
      customerPhone,
      customerEmail,
      orderType,
      deliveryAddress,
      customerNotes,
      items,
      totalAmount,
      deliveryFee,
      paymentMethod,
      gaClientId,
    } = req.body;
    const keyedSubmission = Object.prototype.hasOwnProperty.call(req.body, "checkoutSubmissionToken");
    if (keyedSubmission) {
      res.set("Cache-Control", "no-store");
      if (process.env.CUSTOMER_CHECKOUT_RECOVERY_ENABLED !== "true") {
        return res.status(503).json({ success: false, error: "Checkout recovery is not enabled." });
      }
    }

    if (!customerName || !customerPhone || !orderType || !items || !totalAmount) {
      return res.status(400).json({
        error: "Missing required order fields",
      });
    }
    // Validate the structure and quantities of every submitted item.
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        error: "Your cart is empty or invalid.",
      });
    }

    // Retired campaign: reject new promotional carts, including stale browser tabs.
    if (items.some(item => item && (item.isNovemberSpecial === true || item.clearanceProductId != null || item.promotionCode === "NOV2026-30"))) {
      return res.status(409).json({ success: false, error: "The November Special has ended. Refresh the shop and rebuild your cart at normal prices." });
    }

    for (const item of items) {
      const qty = Number(item.qty);
      const price = Number(item.price);

      if (
        !Number.isSafeInteger(qty) ||
        qty <= 0 ||
        !Number.isFinite(price) ||
        price < 0
      ) {
        return res.status(400).json({
          success: false,
          error: "Your cart contains an invalid quantity or price.",
        });
      }
    }

    // Prevent a submitted total from differing from the cart.
    const subtotalCents = items.reduce(
      (sum, item) =>
        sum + Math.round(Number(item.price) * 100) * Number(item.qty),
      0
    );

    const feeCents = Math.round(Number(deliveryFee || 0) * 100);
    const submittedTotalCents = Math.round(Number(totalAmount) * 100);

    if (
      !Number.isSafeInteger(subtotalCents) ||
      !Number.isSafeInteger(feeCents) ||
      feeCents < 0 ||
      !Number.isSafeInteger(submittedTotalCents) ||
      submittedTotalCents !== subtotalCents + feeCents
    ) {
      return res.status(400).json({
        success: false,
        error: "Order total does not match the cart. Please refresh and try again.",
      });
    }
        // Independently verify November Specials against saved catalogue prices.
    const specialItems = items.filter(
      (item) => item.isNovemberSpecial === true
    );
    if (items.some(item => item.clearanceProductId != null && item.isNovemberSpecial !== true)) {
      return res.status(400).json({success:false,error:'Invalid promotional cart item.'});
    }

    if (specialItems.length > 0) {
      const specialIds = specialItems.map((item) =>
        Number(item.clearanceProductId)
      );

      if (
        specialIds.some(
          (id) => !Number.isSafeInteger(id) || !NOVEMBER_SPECIAL_VARIANTS[id]
        )
      ) {
        return res.status(400).json({
          success: false,
          error: "Invalid November Specials product.",
        });
      }

      const specialResult = await pool.query(
        `SELECT id, product_name, pack_size, promotional_price, retail_price, active
         FROM public.clearance_products
         WHERE promotion_code = 'NOV2026-30'
           AND id = ANY($1::bigint[])`,
        [specialIds]
      );

      const specialsById = new Map(
        specialResult.rows.map((row) => [Number(row.id), row])
      );

      for (const item of specialItems) {
        const id = Number(item.clearanceProductId);
        const product = specialsById.get(id);

        if (
          !product ||
          !product.active ||
          String(item.name) !== String(product.product_name) ||
          String(item.size) !== String(product.pack_size) ||
          Math.abs(Number(item.price) - Number(product.promotional_price)) > 0.001 ||
          Math.abs(Number(item.originalPrice) - Number(product.retail_price)) > 0.001 ||
          String(item.stock_variant_id) !== NOVEMBER_SPECIAL_VARIANTS[id]
        ) {
          return res.status(409).json({
            success: false,
            error: "A November Special has changed. Please refresh your cart.",
          });
        }
      }
    }
        // Mixed checkout: reserve November Specials atomically with order creation.
    const hasNovemberSpecials = specialItems.length > 0;
    let orderNumber = `SM-${Date.now()}`;

    let specialQuantities = new Map();
    let liveSpecialAvailable = new Map();
    if (hasNovemberSpecials) {
      if (process.env.CLEARANCE_CHECKOUT_ENABLED !== 'true' ||
          process.env.CLEARANCE_PAYMENT_INTEGRATION_VERIFIED !== 'true') {
        return res.status(503).json({success:false,error:'November Specials checkout is not enabled.'});
      }
     if (!['PayFast', 'EFT', 'EFT / Proof of Payment'].includes(paymentMethod)) {
  return res.status(400).json({success:false,error:'Choose PayFast or EFT for November Specials.'});
}
      // Serialize mixed reservations with the dedicated Specials checkout.
      orderClient = await pool.connect();
      await orderClient.query('BEGIN');
      try {
        for (const item of specialItems) {
          const id = Number(item.clearanceProductId);
          specialQuantities.set(id, (specialQuantities.get(id) || 0) + Number(item.qty));
        }
        const ids = [...specialQuantities.keys()].sort((a, b) => a - b);
        const locked = await orderClient.query(`SELECT id, product_name, pack_size,
          promotional_price, retail_price, active FROM public.clearance_products
          WHERE promotion_code = 'NOV2026-30' AND id = ANY($1::bigint[])
          ORDER BY id FOR UPDATE`, [ids]);
        if (locked.rows.length !== ids.length) throw new Error('Special no longer available');
        const byId = new Map(locked.rows.map(row => [Number(row.id), row]));
        for (const item of specialItems) {
          const row = byId.get(Number(item.clearanceProductId));
          if (!row || !row.active || String(item.name) !== String(row.product_name) ||
              String(item.size) !== String(row.pack_size) ||
              Math.round(Number(item.price) * 100) !== Math.round(Number(row.promotional_price) * 100) ||
              Math.round(Number(item.originalPrice) * 100) !== Math.round(Number(row.retail_price) * 100) ||
              String(item.stock_variant_id) !== NOVEMBER_SPECIAL_VARIANTS[Number(row.id)]) {
            const err = new Error('A November Special changed; refresh your cart.');
            err.status = 409; throw err;
          }
        }
        const stock = await fetchMainStockAvailability();
        const byVariant = new Map(stock.items.map(row => [String(row.variant_id), row]));
        const reserved = await orderClient.query(`SELECT r.clearance_product_id,
          COALESCE(SUM(r.quantity),0)::int AS qty FROM public.clearance_reservations r
          JOIN public.orders o ON o.id = r.order_id
          WHERE r.clearance_product_id = ANY($1::bigint[])
            AND (r.status = 'RESERVED' OR (r.status = 'CONFIRMED'
              AND o.stock_sync_status IS DISTINCT FROM 'PROCESSED'))
          GROUP BY r.clearance_product_id`, [ids]);
        const reservedById = new Map(reserved.rows.map(row => [Number(row.clearance_product_id), Number(row.qty)]));
        for (const id of ids) {
          const stockRow = byVariant.get(NOVEMBER_SPECIAL_VARIANTS[id]);
          const available = stockRow && stockRow.is_active
            ? Math.max(0, Number(stockRow.quantity_on_hand) - (reservedById.get(id) || 0)) : 0;
          liveSpecialAvailable.set(id, available);
          if (specialQuantities.get(id) > available) {
            const err = new Error(`Only ${available} packs remain for November Special ${id}.`);
            err.status = 409; throw err;
          }
        }
      } catch (err) {
        await orderClient.query('ROLLBACK');
        orderClient.release(); orderClient = null;
        return res.status(err.status || 503).json({success:false,error:err.message});
      }
    }

    let savedOrder;
    if (keyedSubmission) {
      if (hasNovemberSpecials) return res.status(409).json({ success: false, error: "Promotional checkout is not available." });
      const { verifyWithDatabase } = await import("./customer-price-verification.mjs");
      const outcome = await insertCustomerOrder(pool, req.body, req.body.checkoutSubmissionToken, payload => verifyWithDatabase(pool, payload));
      if (!outcome.created) return res.json({ success: true, order: outcome.order, recovered: true });
      savedOrder = outcome.order;
      orderNumber = savedOrder.order_number;
    } else {
    const result = await (orderClient || pool).query(
      `
      INSERT INTO public.orders (
  order_number,
  customer_name,
  customer_phone,
  customer_email,
  order_type,
  delivery_address,
  customer_notes,
  items,
  total_amount,
  delivery_fee,
  payment_method,
  ga_client_id
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
      `,
      [
        orderNumber,
        customerName,
        customerPhone,
        customerEmail,
        orderType,
        deliveryAddress || null,
        customerNotes || null,
        JSON.stringify(items),
        totalAmount,
        deliveryFee || 0,
        paymentMethod,
        gaClientId || null,
      ]
    );

    savedOrder = result.rows[0];
    }

    if (hasNovemberSpecials) {
      for (const [id, qty] of specialQuantities) {
        await orderClient.query(`UPDATE public.clearance_products
          SET available_quantity = $1 WHERE id = $2`,
          [liveSpecialAvailable.get(id) - qty, id]);
        await orderClient.query(`INSERT INTO public.clearance_reservations
          (clearance_product_id, order_id, quantity, status, expires_at)
          VALUES ($1, $2, $3, 'RESERVED', CURRENT_TIMESTAMP + ($4::integer * INTERVAL '1 minute'))`,
          [id, savedOrder.id, qty, paymentMethod === 'PayFast' ? 30 : 1440]);
      }
    }
    if (orderClient) {
      await orderClient.query('COMMIT');
      orderClient.release();
      orderClient = null;
    }

    // ================= NEW ORDER EMAIL NOTIFICATION =================

    try {
      const orderItems = Array.isArray(items) ? items : [];

      const itemRows = orderItems
        .map((item) => {
          const itemName = item.name || item.product || "Product";
          const itemSize = item.size || "";
          const itemQty = Number(item.qty || item.quantity || 0);
          const itemPrice = Number(item.price || 0);

          return `
            <tr>
              <td style="padding: 8px; border-bottom: 1px solid #ddd;">
                ${itemName}
              </td>
              <td style="padding: 8px; border-bottom: 1px solid #ddd;">
                ${itemSize}
              </td>
              <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: center;">
                ${itemQty}
              </td>
              <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: right;">
                R${itemPrice.toFixed(2)}
              </td>
            </tr>
          `;
        })
        .join("");

      const { data, error } = await resend.emails.send({
        from: "The Snack Merchant <orders@thesnackmerchant.co.za>",
        to: ["gideon@thesnackmerchant.co.za"],
        subject: `NEW ONLINE ORDER - ${orderNumber}`,
        html: `
          <div style="font-family: Arial, sans-serif; color: #222; max-width: 700px; margin: 0 auto;">
            <div style="background: #111; color: #d4af37; padding: 20px;">
              <h1 style="margin: 0; font-size: 24px;">
                THE SNACK MERCHANT
              </h1>
              <p style="margin: 6px 0 0; color: #fff;">
                New Online Order Notification
              </p>
            </div>

            <div style="padding: 20px;">
              <h2 style="color: #b8860b;">
                New Order Received
              </h2>

              <p>
                A new customer order has been successfully submitted through the online store.
              </p>

              <h3>Order Details</h3>

              <p>
                <strong>Order Number:</strong> ${orderNumber}<br>
                <strong>Customer:</strong> ${customerName}<br>
                <strong>Phone:</strong> ${customerPhone}<br>
                <strong>Email:</strong> ${customerEmail || "Not provided"}<br>
                <strong>Order Type:</strong> ${orderType}<br>
                <strong>Payment Method:</strong> ${paymentMethod || "Not specified"}
              </p>

              ${
                deliveryAddress
                  ? `
                    <p>
                      <strong>Delivery Address:</strong><br>
                      ${deliveryAddress}
                    </p>
                  `
                  : ""
              }

              <h3>Order Items</h3>

              <table style="width: 100%; border-collapse: collapse;">
                <thead>
                  <tr style="background: #111; color: #d4af37;">
                    <th style="padding: 8px; text-align: left;">Product</th>
                    <th style="padding: 8px; text-align: left;">Size</th>
                    <th style="padding: 8px; text-align: center;">Qty</th>
                    <th style="padding: 8px; text-align: right;">Price</th>
                  </tr>
                </thead>

                <tbody>
                  ${itemRows}
                </tbody>
              </table>

              <div style="margin-top: 20px; font-size: 18px;">
                <strong>Delivery Fee:</strong>
                R${Number(deliveryFee || 0).toFixed(2)}
                <br>

                <strong>Order Total:</strong>
                R${Number(totalAmount).toFixed(2)}
              </div>

              ${
                customerNotes
                  ? `
                    <div style="margin-top: 20px;">
                      <strong>Customer Notes:</strong>
                      <p>${customerNotes}</p>
                    </div>
                  `
                  : ""
              }

              <div style="margin-top: 25px; padding: 15px; background: #f5f5f5;">
                <strong>Action Required:</strong>
                Open the Snack Merchant Admin Orders Dashboard to review and process this order.
              </div>
            </div>
          </div>
        `,
      });

      if (error) {
        console.error("ORDER NOTIFICATION EMAIL ERROR:", error);
      } else {
        console.log(
          `ORDER NOTIFICATION EMAIL SENT: ${orderNumber}`,
          data?.id || ""
        );
      }
    } catch (emailError) {
      console.error(
        "ORDER NOTIFICATION EMAIL ERROR:",
        emailError
      );
    }

    // ================= END EMAIL NOTIFICATION =================

    res.json({
      success: true,
      order: savedOrder,
    });
  } catch (err) {
    if (orderClient) {
      try { await orderClient.query('ROLLBACK'); } catch (rollbackError) {
        console.error('MIXED ORDER ROLLBACK ERROR:', rollbackError);
      }
      orderClient.release();
    }
    // Validation/conflict messages are safe; never return database internals for recovery requests.
    if (Object.prototype.hasOwnProperty.call(req.body || {}, "checkoutSubmissionToken")) {
      const status = [400,409].includes(err.status) ? err.status : 503;
      return res.status(status).json({ success: false, error: status === 503 ? "Checkout outcome could not be confirmed. Recover using the original submission reference." : err.message });
    }
    console.error("CREATE ORDER ERROR:", err);

    res.status(500).json({
      error: "Failed to create order",
      details: err.message,
    });
  }
});

const PORT = process.env.PORT || 5000;
const sendGA4Event = async (clientId, eventName, params = {}) => {
  try {
    const measurementId = process.env.GA4_MEASUREMENT_ID;
    const apiSecret = process.env.GA4_API_SECRET;

    if (!measurementId || !apiSecret) {
      console.warn("GA4 Measurement Protocol credentials missing");
      return;
    }

    const response = await fetch(
      `https://www.google-analytics.com/mp/collect?measurement_id=${measurementId}&api_secret=${apiSecret}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: clientId,
          events: [
            {
              name: eventName,
              params,
            },
          ],
        }),
      }
    );

    if (!response.ok) {
      console.error("GA4 EVENT ERROR:", response.status);
    }
  } catch (err) {
    console.error("GA4 EVENT ERROR:", err);
  }
};

// Clearance PayFast notifications are verified independently of the legacy flow.
// Signature, merchant, order amount and PayFast server validation must ALL pass.
async function verifyClearancePayFastITN(itn, order) {
  const expectedMerchant = process.env.PAYFAST_MERCHANT_ID;
  if (!expectedMerchant || String(itn.merchant_id || '') !== expectedMerchant) return false;
  const actualCents = Math.round(Number(itn.amount_gross) * 100);
  const expectedCents = Math.round(Number(order.total_amount) * 100);
  if (!Number.isSafeInteger(actualCents) || actualCents !== expectedCents) return false;
  const suppliedSignature = String(itn.signature || '').toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(suppliedSignature)) return false;
  const fields = Object.entries(itn)
    .filter(([key, value]) => key !== 'signature' && value !== undefined && value !== null && String(value) !== '')
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value).trim()).replace(/%20/g, '+')}`);
  const passphrase = String(process.env.PAYFAST_PASSPHRASE || '').trim();
  if (passphrase) fields.push(`passphrase=${encodeURIComponent(passphrase).replace(/%20/g, '+')}`);
  const calculated = crypto.createHash('md5').update(fields.join('&')).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(suppliedSignature), Buffer.from(calculated))) return false;
  const configured = String(process.env.PAYFAST_URL || '');
  const sandbox = configured.includes('sandbox.payfast.co.za');
  const validationUrl = sandbox
    ? 'https://sandbox.payfast.co.za/eng/query/validate'
    : 'https://www.payfast.co.za/eng/query/validate';
  const validationBody = Object.entries(itn)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value)).replace(/%20/g, '+')}`)
    .join('&');
  const response = await fetch(validationUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: validationBody, signal: AbortSignal.timeout(10000)
  });
  return response.ok && (await response.text()).trim() === 'VALID';
}

// ================= PAYFAST ITN ROUTE =================

app.post("/payfast-notify", async (req, res) => {
  try {
    const itn = req.body;

    // Do not log the full notification: it may contain customer and payment data.
    console.log("PAYFAST ITN RECEIVED:", { orderNumber: itn?.m_payment_id, status: itn?.payment_status });

    const orderNumber = itn.m_payment_id;
    const paymentStatus = itn.payment_status;
    const paymentAmount = Number(itn.amount_gross || 0);

    if (!orderNumber) {
      return res.status(400).send("Missing m_payment_id");
    }

    // Clearance ITNs require signature, amount and PayFast server validation.
    // Route by reserved order-number namespace, including unknown/deleted orders.
    // Never allow clearance-prefixed notifications to reach legacy status updates.
    if (String(orderNumber).startsWith("SM-CL-")) {
      const exists = await pool.query(
        "SELECT 1 FROM public.orders WHERE order_number = $1 LIMIT 1", [orderNumber]);
      if (!exists.rowCount) return res.status(404).send("Unknown clearance order");
    }
    const clearanceGuard = await pool.query(`
      SELECT 1 FROM public.orders o
      JOIN public.clearance_reservations r ON r.order_id = o.id
      WHERE o.order_number = $1 LIMIT 1`, [orderNumber]);
    if (clearanceGuard.rowCount) {
      const lookup = await pool.query(`
        SELECT DISTINCT o.id, o.total_amount, o.payment_method
        FROM public.orders o
        JOIN public.clearance_reservations r ON r.order_id = o.id
        WHERE o.order_number = $1`, [orderNumber]);
      const order = lookup.rows[0];
      if (!order || order.payment_method !== 'PayFast' ||
          !await verifyClearancePayFastITN(itn, order)) {
        console.error('CLEARANCE PAYFAST ITN REJECTED:', orderNumber);
        return res.status(400).send('Invalid clearance payment notification');
      }
      if (paymentStatus === 'COMPLETE') {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await app.locals.confirmClearanceReservation(order.id, client);
          await client.query('COMMIT');
          // Only after verified payment and committed reservation confirmation.
          // Do not return an ITN error if stock sync fails: retry is safe.
          try {
            if (String(orderNumber).startsWith('SM-CL-')) {
              await app.locals.syncPaidNovemberSpecialOrder(order.id);
            } else {
              const mixedPaid = await pool.query('SELECT * FROM public.orders WHERE id = $1', [order.id]);
              await syncPaidCustomerOrderToStockControl(mixedPaid.rows[0]);
            }
          } catch (syncError) {
            console.error('CLEARANCE STOCK SYNC FAILED:', orderNumber, syncError);
          }
        } catch (err) {
          await client.query('ROLLBACK');
          console.error('CLEARANCE PAYMENT RECONCILIATION FAILED:', err);
          return res.status(500).send('Clearance reconciliation failed');
        } finally { client.release(); }
      }
      // FAILED/CANCELLED notifications are verified but never release stock
      // automatically: an EFT/manual reconciliation or delayed payment may exist.
      return res.status(200).send('OK');
    }

    if (String(orderNumber).startsWith("SM-CL-")) {
      return res.status(409).send("Clearance reservation missing; manual reconciliation required");
    }

    // Normal orders must pass the same independent PayFast checks as clearance.
    const normalOrderResult = await pool.query(
  `SELECT id, order_number, items, total_amount, credit_applied,
        payment_method, payment_status, stock_sync_status, to_jsonb(orders)->>'checkout_submission_hash' AS checkout_submission_hash
 FROM public.orders
 WHERE order_number = $1
 LIMIT 1`,
  [orderNumber]
);
    const normalOrder = normalOrderResult.rows[0];
    if (!normalOrder) return res.status(404).send("Unknown order");
    if (normalOrder.payment_method !== "PayFast" ||
        !await verifyClearancePayFastITN(itn, require("./customer-credit-payment").gatewayVerificationOrder(normalOrder))) {
      console.error("NORMAL PAYFAST ITN REJECTED:", orderNumber);
      return res.status(400).send("Invalid payment notification");
    }
    if (!["COMPLETE", "FAILED", "CANCELLED"].includes(paymentStatus)) {
      return res.status(400).send("Unsupported payment status");
    }

    // Recovery-enabled payments must match the allocated attempt. Never allow a
    // second provider transaction to silently overwrite a recorded payment.
    if(normalOrder.checkout_submission_hash && paymentStatus !== "COMPLETE") return res.status(200).send("OK"); // uncertain; no retry authorization

    let newPaymentStatus = "Awaiting Payment";
    let newOrderStatus = "Awaiting Payment";

    if (paymentStatus === "COMPLETE") {
      newPaymentStatus = "Paid";
      newOrderStatus = "Paid";
    } else if (
      paymentStatus === "FAILED" ||
      paymentStatus === "CANCELLED"
    ) {
      newPaymentStatus = paymentStatus === "FAILED" ? "Payment Failed" : "Cancelled";
      newOrderStatus = paymentStatus === "FAILED" ? "Payment Failed" : "Cancelled";
    }

   const updateNormalPayment = db => db.query(
  `
  UPDATE public.orders
  SET
  payment_status = CASE
  WHEN payment_status = 'Paid' THEN payment_status
  ELSE $1
END,
order_status = CASE
  WHEN payment_status = 'Paid' OR $1 = 'Paid' THEN 'Paid'
  ELSE $2
END,  
    amount_paid = CASE
      WHEN $1 = 'Paid' AND COALESCE(credit_applied,0) > 0
      THEN total_amount - credit_applied
      ELSE amount_paid
    END,
    updated_at = CURRENT_TIMESTAMP
  WHERE order_number = $3
  AND payment_status IS DISTINCT FROM 'Paid'
  AND payment_status IS DISTINCT FROM 'Cancelled'
  AND order_status IS DISTINCT FROM 'Cancelled'
RETURNING *
  `,
  [newPaymentStatus, newOrderStatus, orderNumber]
);
const updateResult = normalOrder.checkout_submission_hash
  ? await require("./customer-payfast-gateway").reconcileVerifiedPayment(pool,normalOrder,itn,updateNormalPayment)
  : await updateNormalPayment(pool);
if(!updateResult){
  console.error("RECOVERY PAYMENT RECONCILIATION REQUIRED",orderNumber);
  return res.status(409).send("Payment requires manual reconciliation");
}
const updatedOrder = updateResult.rows[0];

if (!updatedOrder) {
  const lateCheck = await pool.query(
    'SELECT order_status,payment_status FROM public.orders WHERE order_number=$1',
    [orderNumber]
  );

  const current = lateCheck.rows[0];

  if (current && (
    current.order_status === 'Cancelled' ||
    current.payment_status === 'Cancelled'
  )) {
    if (paymentStatus === 'COMPLETE') {
      console.error('VERIFIED LATE PAYFAST PAYMENT REQUIRES RECONCILIATION',{
        orderNumber,
        providerPaymentId:String(itn.pf_payment_id||''),
        amount:paymentAmount
      });
      await require("./customer-payfast-gateway").recordPaymentReconciliation(
        pool,orderNumber,itn,"PAYMENT_AFTER_CANCELLATION"
      );

      return res.status(200).send('Cancelled order: payment recorded for reconciliation');
    }

    return res.status(200).send('Order already cancelled');
  }
}
if (
  paymentStatus === "COMPLETE" &&
  updatedOrder &&
  updatedOrder.ga_client_id
) {
  await sendGA4Event(
    updatedOrder.ga_client_id,
    "purchase",
    {
      transaction_id: orderNumber,
      value: paymentAmount,
      currency: "ZAR",
    }
  );

  console.log("GA4 PURCHASE SENT:", orderNumber);
}
    // Synchronise verified, paid customer orders with Stock Control.
if (paymentStatus === "COMPLETE") {
  try {
    const paidOrderResult = await pool.query(
      `SELECT order_number, items, payment_method,
              payment_status, stock_sync_status
       FROM public.orders
       WHERE order_number = $1
       LIMIT 1`,
      [orderNumber]
    );

    const paidOrder = paidOrderResult.rows[0];

    if (!paidOrder || paidOrder.payment_status !== "Paid") {
      throw new Error("Verified customer order is not marked Paid");
    }

    if (paidOrder.stock_sync_status !== "PROCESSED" &&
        paidOrder.stock_sync_status !== "SUPPLIER_FULFILMENT" &&
        (paidOrder.stock_sync_status !== "MANUAL_REVIEW" ||
          (/^SM-[0-9]+(-[0-9a-f]{16})?$/.test(orderNumber) && !((typeof paidOrder.items === "string" ? JSON.parse(paidOrder.items) : paidOrder.items) || []).some(i=>i.isNovemberSpecial)))) {
      await syncPaidCustomerOrderToStockControl(paidOrder);
    }
  } catch (stockSyncError) {
    console.error(
      "CUSTOMER STOCK SYNC ERROR:",
      orderNumber,
      stockSyncError
    );
  }
}

res.status(200).send("OK");
  } catch (err) {
    console.error("PAYFAST ITN ERROR:", err);
    res.status(500).send("ITN failed");
  }
});

// ================= ORDER PAYMENT LINK ROUTE =================

app.post("/orders/:id/create-payment-link", async (req, res) => {
  try {
    const { id } = req.params;

    const orderResult = await pool.query(
      `
      SELECT *
      FROM public.orders
      WHERE id = $1
      `,
      [id]
    );

    if (orderResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: "Order not found",
      });
    }

    const order = orderResult.rows[0];
    if (order.checkout_submission_hash) return res.status(409).json({ success: false, error: "Use the secure checkout payment recovery flow for this order." });
    const clearanceGuard = await pool.query(
      'SELECT 1 FROM public.clearance_reservations WHERE order_id = $1 LIMIT 1', [id]
    );
    if (clearanceGuard.rowCount) {
      // Clearance links use the persisted, server-calculated order total.
      // Never use /create-payment (which accepts browser-supplied amounts).
      const clearanceEnabled =
        process.env.CLEARANCE_CHECKOUT_ENABLED === 'true' &&
        process.env.CLEARANCE_PAYMENT_INTEGRATION_VERIFIED === 'true';
      if (!clearanceEnabled) return res.status(503).json({
        success: false, error: 'Clearance PayFast checkout is not enabled yet.'
      });
      if (order.payment_method !== 'PayFast') return res.status(409).json({
        success: false, error: 'This clearance order is not a PayFast order.'
      });
      const reservations = await pool.query(
        `SELECT status, expires_at, (expires_at IS NOT NULL AND expires_at <= CURRENT_TIMESTAMP) AS expired
         FROM public.clearance_reservations WHERE order_id = $1`, [id]
      );
      if (!reservations.rows.length ||
          reservations.rows.some(row => row.status !== 'RESERVED' || row.expired || !row.expires_at) ||
          order.payment_status === 'Paid' ||
          order.order_status === 'Cancelled') {
        return res.status(409).json({
          success: false, error: 'This clearance reservation is not awaiting payment.'
        });
      }
    }

    if (!clearanceGuard.rowCount && !require("./customer-admin-payment").legacyEligible(order)) return res.status(409).json({success:false,error:"Order is not eligible for another PayFast payment. Check payment status and delivery details."});

    const paymentData = {
      merchant_id: process.env.PAYFAST_MERCHANT_ID,
      merchant_key: process.env.PAYFAST_MERCHANT_KEY,

      return_url: `${process.env.APP_URL}/payment-success`,
      cancel_url: `${process.env.APP_URL}/payment-cancelled`,
      notify_url: `${process.env.BACKEND_URL}/payfast-notify`,

      name_first: order.customer_name || "Customer",
      email_address: order.customer_email || "customer@example.com",

      m_payment_id: order.order_number,
      amount: Number(order.total_amount).toFixed(2),
      item_name: `The Snack Merchant Order ${order.order_number}`,
    };

    const passphrase = process.env.PAYFAST_PASSPHRASE || "";

    let pfOutput = "";

    for (let key in paymentData) {
      if (paymentData[key] !== "") {
        pfOutput += `${key}=${encodeURIComponent(paymentData[key]).replace(
          /%20/g,
          "+"
        )}&`;
      }
    }

    pfOutput = pfOutput.slice(0, -1);

    if (passphrase !== "") {
      pfOutput += `&passphrase=${encodeURIComponent(passphrase.trim()).replace(
        /%20/g,
        "+"
      )}`;
    }

    const signature = crypto
      .createHash("md5")
      .update(pfOutput)
      .digest("hex");

    paymentData.signature = signature;

    const queryString = new URLSearchParams(paymentData).toString();
    const paymentUrl = `${process.env.PAYFAST_URL}?${queryString}`;

    res.json({
      success: true,
      orderId: order.id,
      orderNumber: order.order_number,
      totalAmount: Number(order.total_amount),
      paymentUrl,
    });
  } catch (error) {
    console.error("ORDER PAYMENT LINK ERROR:", error);

    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// ================= PAYFAST PAYMENT ROUTE =================

app.post("/create-payment", async (req, res) => {
  try {
    const { amount, customerName, customerEmail, orderNumber, itemName, itemDescription } = req.body;
    // The legacy payment endpoint accepts a browser-supplied amount. Do not
    // allow it to generate a clearance payment link.
    const clearanceGuard = await pool.query(`
      SELECT 1 FROM public.orders o
      JOIN public.clearance_reservations r ON r.order_id = o.id
      WHERE o.order_number = $1 LIMIT 1`, [orderNumber || '']);
    if (String(orderNumber || "").startsWith("SM-CL-") || clearanceGuard.rowCount) return res.status(503).json({
      success: false, error: 'Clearance PayFast checkout is not enabled yet.'
    });

    const verifiedOrderResult = await pool.query(
      `SELECT order_number, total_amount, payment_method, payment_status, order_status, order_type, delivery_address, delivery_fee, amount_paid, to_jsonb(o)->>'checkout_submission_hash' AS checkout_submission_hash FROM public.orders o WHERE order_number = $1 LIMIT 1`,
      [orderNumber || ""]
    );
    const verifiedOrder = verifiedOrderResult.rows[0];
    if (!verifiedOrder || verifiedOrder.checkout_submission_hash || verifiedOrder.payment_method !== "PayFast" || !require("./customer-admin-payment").legacyEligible(verifiedOrder) ||
        !Number.isFinite(Number(verifiedOrder.total_amount)) ||
        Number(verifiedOrder.total_amount) <= 0) {
      return res.status(400).json({ success: false, error: "Invalid PayFast order" });
    }

    const paymentData = {
  merchant_id: process.env.PAYFAST_MERCHANT_ID,
  merchant_key: process.env.PAYFAST_MERCHANT_KEY,

   return_url: `${process.env.APP_URL}/payment-success`,
   cancel_url: `${process.env.APP_URL}/payment-cancelled`,
   notify_url: `${process.env.BACKEND_URL}/payfast-notify`,

  name_first: customerName || "Customer",

  email_address:
    customerEmail || "gideonfick@gmail.com",

  m_payment_id: orderNumber,

  amount: Number(verifiedOrder.total_amount).toFixed(2),
  item_name: itemName || itemDescription || "Snack Merchant Order",
};

// ================= SIGNATURE =================
const passphrase = process.env.PAYFAST_PASSPHRASE || "";

let pfOutput = "";

for (let key in paymentData) {
  if (paymentData[key] !== "") {
    pfOutput += `${key}=${encodeURIComponent(
      paymentData[key]
    ).replace(/%20/g, "+")}&`;
  }
}

pfOutput = pfOutput.slice(0, -1);

if (passphrase !== "") {
  pfOutput += `&passphrase=${encodeURIComponent(
    passphrase.trim()
  ).replace(/%20/g, "+")}`;
}

const signature = crypto
  .createHash("md5")
  .update(pfOutput)
  .digest("hex");

paymentData.signature = signature;

    const queryString = new URLSearchParams(paymentData).toString();

    const paymentUrl = `${process.env.PAYFAST_URL}?${queryString}`;
    // Do not log payment URLs or customer details.

    res.json({
      success: true,
      paymentUrl,
    });
  } catch (error) {
    console.error("PAYFAST ERROR:", error);

    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});