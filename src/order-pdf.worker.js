import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
const EFT_BANK = "Capitec";
const EFT_ACCOUNT_NAME = "The Snack Merchant";
const EFT_ACCOUNT_NUMBER = "2546259586";
const EFT_BRANCH_CODE = "470010";
const normalizeOrderStatus = (status) => {
  if (!status || status === "New") return "New Order";
  if (status === "Preparing") return "Paid";
  if (status === "Ready") return "Ready for Collection";
  if (status === "Dispatched") return "Dispatched";
  if (status === "Collected") return "Closed";
  if (status === "Delivered") return "Closed";
  if (status === "Pending Stock Confirmation")
    return "Pending Stock Confirmation";
  if (status === "Collection Approved") return "Collection Approved";
  if (status === "Converted to PUDO Delivery")
    return "Converted to PUDO Delivery";
  if (status === "Awaiting Payment") return "Awaiting Payment";
  return status;
};

function financialCents(value){
 const number=Number(value??0);
 const result=Math.round(number*100);

 if(
  !Number.isFinite(number)||
  !Number.isSafeInteger(result)||
  result<0||
  Math.abs(number*100-result)>0.000001
 ){
  throw new Error('Invalid order financial amounts. Reconciliation required.');
 }

 return result;
}

function financialSummary(order,total){
 const totalCents=financialCents(total);
 const credit=financialCents(order.credit_applied);
 const cash=financialCents(order.amount_paid);

 const cancelled=
  order.order_status==='Cancelled'||
  order.payment_status==='Cancelled';

 if(credit>0){
  if(credit+cash>totalCents){
   throw new Error('Order payment amounts require reconciliation.');
  }

  if(
   !cancelled&&
   order.payment_status==='Paid'&&
   credit+cash!==totalCents
  ){
   throw new Error('Paid order balance requires reconciliation.');
  }

  if(
   !cancelled&&
   order.payment_status!=='Paid'&&
   credit+cash===totalCents
  ){
   throw new Error('Order payment status requires reconciliation.');
  }
 }

 return {
  totalCents,
  credit,
  cash,
  cancelled,
  outstanding:totalCents-credit-cash,
  refunded:financialCents(order.amount_refunded),
  issued:financialCents(order.amount_credited)
 };
}

const financialMoney=cents=>`R${(cents/100).toFixed(2)}`;

function drawFinancialBreakdown(doc,financial,y){
 const rows=[
  ['Customer credit applied',financial.credit],
  ['Actual cash received',financial.cash]
 ];

 if(financial.cancelled){
  rows.push(
   ['Cash refund recorded',financial.refunded],
   ['Additional credit issued',financial.issued]
  );
 }else{
  rows.push(
   ['Outstanding payment',financial.outstanding]
  );
 }

 doc.setFontSize(10);
 doc.setTextColor(0,0,0);

 for(const [label,amount] of rows){
  doc.text(label+':',105,y);
  doc.text(financialMoney(amount),190,y,{align:'right'});
  y+=8;
 }

 if(financial.cancelled){
  doc.setTextColor(160,40,40);
  doc.text('Cancelled - no payment required.',105,y);
  y+=8;
 }

 return y;
}

const generateInvoicePDF = (order, logoBytes) => {
  const doc = new jsPDF();

  const orderStatus = normalizeOrderStatus(order.order_status);
const paymentStatus = order.payment_status || "-";
const isManualOrder = order.order_type === "Manual Order";

  const isPaid =
    paymentStatus === "Paid" ||
    ["Paid", "Ready for Collection", "Dispatched", "Closed"].includes(orderStatus);

  const isFinal =
    ["Paid", "Ready for Collection", "Dispatched", "Closed"].includes(orderStatus);

  const cancelled =
    orderStatus === "Cancelled" ||
    paymentStatus === "Cancelled";

  const invoiceTitle = cancelled
    ? "CANCELLED INVOICE"
    : isPaid || isFinal
      ? "PAID INVOICE"
      : "PRO FORMA INVOICE";

  const productsTotal = (order.items || []).reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0),
    0
  );

  const deliveryFee = Number(order.delivery_fee || 0);
  const hasDeliveryFee = deliveryFee > 0;
  const finalTotal = Number(order.total_amount || productsTotal + deliveryFee);
  const financial = financialSummary(order,finalTotal);

  if(
   financial.credit>0&&
   !financial.cancelled&&
   (isPaid||isFinal)&&
   paymentStatus!=="Paid"
  ){
   throw new Error("Payment status requires reconciliation before generating the invoice.");
  }

  try {
    if (logoBytes) doc.addImage(logoBytes, "PNG", 18, 10, 28, 28);
  } catch (error) {
    console.warn("Invoice logo could not be loaded:", error);
  }

  doc.setFontSize(22);
  doc.setTextColor(212, 175, 55);
  doc.text("THE SNACK MERCHANT", 52, 22);

  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text("Artisan Nuts • Dried Fruit • Snacks", 52, 30);

  doc.setFontSize(10);
  doc.setTextColor(80, 80, 80);
  doc.text("WhatsApp: 068 759 7884", 52, 38);
  doc.text("Email: info@thesnackmerchant.co.za", 52, 45);
  doc.text("Website: www.thesnackmerchant.co.za", 52, 52);

  doc.setFontSize(16);
  doc.setTextColor(isPaid || isFinal ? 20 : 160, isPaid || isFinal ? 120 : 90, 20);
  doc.text(invoiceTitle, 145, 20);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`Invoice #: ${order.invoice_number || order.order_number}`, 145, 30);
  doc.text(`Date: ${new Date(order.created_at).toLocaleString()}`, 145, 38);

  if (!isManualOrder) {
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.4);
  doc.rect(105, 55, 85, 35);

  doc.setFontSize(9);
  doc.text("Order Status", 109, 63);

  doc.setFontSize(11);
  const wrappedOrderStatus = doc.splitTextToSize(orderStatus || "-", 76);
  doc.text(wrappedOrderStatus, 109, 72);
}

  doc.setFontSize(13);
  doc.setTextColor(212, 175, 55);
  doc.text("Customer Details", 20, 60);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`Name: ${order.customer_name || "-"}`, 20, 70);
  doc.text(`Phone: ${order.customer_phone || "-"}`, 20, 78);
  doc.text(`Email: ${order.customer_email || "Not provided"}`, 20, 86);
  doc.text(`Order Type: ${order.order_type || "-"}`, 20, 94);

  if (hasDeliveryFee) {
    doc.text(`Delivery / PUDO Fee: R${deliveryFee.toFixed(2)}`, 20, 110);
  }

  autoTable(doc, {
    startY: hasDeliveryFee ? 122 : 114,
    head: [["Product", "Size", "Qty", "Unit Price", "Line Total"]],
    body: [
      ...(order.items || []).map((item) => {
        const unitPrice = Number(item.price || 0);
        const qty = Number(item.qty || 0);

        return [
          item.name || "-",
          item.size || "-",
          qty,
          `R${unitPrice.toFixed(2)}`,
          `R${(unitPrice * qty).toFixed(2)}`,
        ];
      }),
      ...(hasDeliveryFee
        ? [["PUDO Delivery", "-", 1, `R${deliveryFee.toFixed(2)}`, `R${deliveryFee.toFixed(2)}`]]
        : []),
    ],
    styles: {
      fontSize: 9,
      cellPadding: 2,
    },
    headStyles: {
      fillColor: [212, 175, 55],
      textColor: [0, 0, 0],
      fontStyle: "bold",
    },
    alternateRowStyles: {
      fillColor: [250, 248, 235],
    },
  });

  let finalY = doc.lastAutoTable.finalY + 12;

  const summaryHeight =
    financial.credit>0||financial.cancelled ? 85 : 30;

  if(
   finalY+summaryHeight>
   doc.internal.pageSize.height-32
  ){
   doc.addPage();
   finalY=25;
  }

  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text(`Products Total: R${productsTotal.toFixed(2)}`, 130, finalY);

  if (hasDeliveryFee) {
    doc.text(`Delivery / PUDO Fee: R${deliveryFee.toFixed(2)}`, 130, finalY + 8);
  }

  doc.setFontSize(14);
  doc.setTextColor(212, 175, 55);
  doc.text(
    `Final Total: R${finalTotal.toFixed(2)}`,
    130,
    hasDeliveryFee ? finalY + 18 : finalY + 10
  );

  let paymentY = hasDeliveryFee ? finalY + 25 : finalY + 22;

  if(financial.credit>0||financial.cancelled){
   paymentY=drawFinancialBreakdown(
    doc,financial,paymentY+8
   )+10;
  }

// Keep the payment section clear of the fixed footer.
// Payment Instructions is the longest section and extends about 68mm below paymentY.
const paymentSectionBottom =
  isPaid || isFinal
    ? paymentY + 18
    : paymentY + 68;

const footerSafeY = doc.internal.pageSize.height - 32;

if (paymentSectionBottom > footerSafeY) {
  doc.addPage();
  paymentY = 25;
}


const paymentNotRequiredYet =
  !isManualOrder &&
  [
    "New Order",
    "Pending Stock Confirmation",
  ].includes(orderStatus);

  doc.setFontSize(13);
  doc.setTextColor(212, 175, 55);

  if (financial.cancelled) {
    doc.setTextColor(160,40,40);
    doc.text("Order Cancelled",20,paymentY);

    doc.setFontSize(10);
    doc.setTextColor(0,0,0);
    doc.text(
     "This document is retained for order history.",
     20,paymentY+10
    );
    doc.text(
     "No further payment is required.",
     20,paymentY+18
    );

  } else if (isPaid || isFinal) {
    doc.text("Payment Confirmation", 20, paymentY);

    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text(
     financial.credit>0
      ? "Order fully settled using customer credit and any cash payment shown above."
      : "Payment has been received for this order.",
     20,paymentY+10
    );
    doc.text("Thank you for your purchase from The Snack Merchant.", 20, paymentY + 18);
  } else if (paymentNotRequiredYet) {
    const isCollectionOrder = order.order_type === "Collection";

    doc.text("Payment Status", 20, paymentY);

    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);

    doc.text("This is a pro forma invoice for order review only.", 20, paymentY + 10);
    doc.text("Payment is not required yet.", 20, paymentY + 18);

    if (isCollectionOrder) {
      doc.text(
        "We will confirm local Centurion stock availability before requesting payment.",
        20,
        paymentY + 28
      );
    } else {
      doc.text(
        "We will confirm your order before requesting payment.",
        20,
        paymentY + 28
      );
    }
  } else if(
   financial.credit>0&&
   (
    order.payment_method==="PayFast"||
    financial.cash>0||
    financial.outstanding<=0||
    !["Collection Approved","Awaiting Payment"].includes(orderStatus)
   )
  ){
    doc.text("Payment Status",20,paymentY);
    doc.setFontSize(10);
    doc.setTextColor(0,0,0);

    doc.text(
     financial.outstanding>0
      ? `Outstanding balance: ${financialMoney(financial.outstanding)}`
      : "Payment confirmation required.",
     20,paymentY+10
    );

    doc.text(
     "Contact The Snack Merchant to confirm existing payment instructions.",
     20,paymentY+20
    );

    doc.text(
     "Do not make a duplicate EFT or online payment.",
     20,paymentY+30
    );

  } else {
    doc.text("Payment Instructions", 20, paymentY);

    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);

    doc.text(
      financial.credit>0
        ? `Amount payable: ${financialMoney(financial.outstanding)}. Pay only this outstanding amount.`
        : "This is a pro forma invoice. Payment is required before collection or dispatch.",
      20,
      paymentY + 10
    );

    doc.text("EFT Banking Details:", 20, paymentY + 22);
    doc.text(`Bank: ${EFT_BANK}`, 20, paymentY + 30);
    doc.text(`Account Name: ${EFT_ACCOUNT_NAME}`, 20, paymentY + 38);
    doc.text(`Account Number: ${EFT_ACCOUNT_NUMBER}`, 20, paymentY + 46);
    doc.text(`Branch Code: ${EFT_BRANCH_CODE}`, 20, paymentY + 54);
    doc.text(`Reference: ${order.invoice_number || order.order_number || ""}`, 20, paymentY + 62);

    doc.text("For PayFast online payment, please use the secure payment link sent separately.", 20, paymentY + 68);
  }

  const pageHeight = doc.internal.pageSize.height;

  doc.setDrawColor(212, 175, 55);
  doc.line(20, pageHeight - 25, 190, pageHeight - 25);

  doc.setFontSize(9);
  doc.setTextColor(80, 80, 80);

  doc.text("The Snack Merchant • Quality You Can Taste", 20, pageHeight - 18);
  doc.text("WhatsApp: 068 759 7884", 20, pageHeight - 12);
  doc.text("Email: info@thesnackmerchant.co.za", 20, pageHeight - 6);

  if (isPaid || isFinal) {
    doc.text("Thank you for supporting The Snack Merchant.", 95, pageHeight - 6);
  } else {
    doc.setFontSize(8);
doc.setTextColor(80, 80, 80);
doc.text(
  "The Snack Merchant is not registered for VAT. No VAT has been charged on this invoice.",
  95,
  pageHeight - 12
);
    doc.text("Prices and stock availability are subject to confirmation.", 95, pageHeight - 6);
  }

  const bytes = doc.output("arraybuffer");
  return bytes;
};

const generateReceiptPDF = (order, logoBytes) => {
  if(
   order.order_status==="Cancelled"||
   order.payment_status==="Cancelled"
  ){
   throw new Error("A cancelled order cannot generate an active payment receipt.");
  }

  if(
   financialCents(order.credit_applied)>0&&
   order.payment_status!=="Paid"
  ){
   throw new Error("Payment must be confirmed before generating a receipt.");
  }

  const doc = new jsPDF();

  const orderStatus = normalizeOrderStatus(order.order_status);

  const productsTotal = (order.items || []).reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0),
    0
  );

  const deliveryFee = Number(order.delivery_fee || 0);
  const hasDeliveryFee = deliveryFee > 0;
  const finalTotal = Number(order.total_amount || productsTotal + deliveryFee);
  const financial = financialSummary(order,finalTotal);

  try {
    if (logoBytes) doc.addImage(logoBytes, "PNG", 18, 10, 28, 28);
  } catch (error) {
    console.warn("Receipt logo could not be loaded:", error);
  }

  doc.setFontSize(22);
  doc.setTextColor(212, 175, 55);
  doc.text("THE SNACK MERCHANT", 52, 22);

  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text("Artisan Nuts • Dried Fruit • Snacks", 52, 30);

  doc.setFontSize(10);
  doc.setTextColor(80, 80, 80);
  doc.text("WhatsApp: 068 759 7884", 52, 38);
  doc.text("Email: info@thesnackmerchant.co.za", 52, 45);
  doc.text("Website: www.thesnackmerchant.co.za", 52, 52);

  doc.setFontSize(14);
  doc.setTextColor(20, 120, 20);
  doc.text("PAYMENT RECEIPT", 145, 20);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`Receipt #: ${order.invoice_number || order.order_number}`, 135, 30);
  doc.text(`Date: ${new Date().toLocaleString()}`, 135, 38);

  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.4);
  doc.rect(105, 55, 85, 35);

  doc.setFontSize(9);
  doc.text("Receipt Status", 109, 63);

  doc.setFontSize(11);
  doc.text("PAID", 109, 72);

  doc.setFontSize(9);
  doc.text("Order Status", 109, 80);

  doc.setFontSize(11);
  const wrappedOrderStatus = doc.splitTextToSize(orderStatus || "-", 76);
  doc.text(wrappedOrderStatus, 109, 87);

  doc.setFontSize(13);
  doc.setTextColor(212, 175, 55);
  doc.text("Customer Details", 20, 60);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`Name: ${order.customer_name || "-"}`, 20, 70);
  doc.text(`Phone: ${order.customer_phone || "-"}`, 20, 78);
  doc.text(`Email: ${order.customer_email || "Not provided"}`, 20, 86);
  doc.text(`Order Type: ${order.order_type || "-"}`, 20, 94);

  autoTable(doc, {
    startY: 112,
    head: [["Product", "Size", "Qty", "Unit Price", "Line Total"]],
    body: [
      ...(order.items || []).map((item) => {
        const unitPrice = Number(item.price || 0);
        const qty = Number(item.qty || 0);

        return [
          item.name || "-",
          item.size || "-",
          qty,
          `R${unitPrice.toFixed(2)}`,
          `R${(unitPrice * qty).toFixed(2)}`,
        ];
      }),
      ...(hasDeliveryFee
        ? [["PUDO Delivery", "-", 1, `R${deliveryFee.toFixed(2)}`, `R${deliveryFee.toFixed(2)}`]]
        : []),
    ],
    styles: {
      fontSize: 9,
      cellPadding: 2,
    },
    headStyles: {
      fillColor: [212, 175, 55],
      textColor: [0, 0, 0],
      fontStyle: "bold",
    },
    alternateRowStyles: {
      fillColor: [250, 248, 235],
    },
  });

  let finalY = doc.lastAutoTable.finalY + 12;

  const summaryHeight =
    financial.credit>0||financial.cancelled ? 85 : 30;

  if(
   finalY+summaryHeight>
   doc.internal.pageSize.height-32
  ){
   doc.addPage();
   finalY=25;
  }

  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text(`Products Total: R${productsTotal.toFixed(2)}`, 130, finalY);

  if (hasDeliveryFee) {
    doc.text(`Delivery / PUDO Fee: R${deliveryFee.toFixed(2)}`, 130, finalY + 8);
  }

  doc.setFontSize(15);
  doc.setTextColor(20, 120, 20);
  doc.text(
    financial.credit>0
      ? `Total Settled: R${finalTotal.toFixed(2)}`
      : `Total Paid: R${finalTotal.toFixed(2)}`,
    130,
    hasDeliveryFee ? finalY + 18 : finalY + 10
  );

  let receiptY = hasDeliveryFee ? finalY + 35 : finalY + 28;

  if(financial.credit>0){
   receiptY=drawFinancialBreakdown(
    doc,financial,receiptY
   )+10;
  }

  if(
   receiptY+26>
   doc.internal.pageSize.height-32
  ){
   doc.addPage();
   receiptY=25;
  }

  doc.setFontSize(13);
  doc.setTextColor(212, 175, 55);
  doc.text("Payment Confirmation", 20, receiptY);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(
   financial.credit>0
    ? "This order has been fully settled."
    : "Payment has been received for this order.",
   20,receiptY+10
  );
  doc.text(
   financial.credit>0
    ? "Customer credit and actual cash received are shown separately."
    : "This receipt confirms payment received by The Snack Merchant.",
   20,receiptY+18
  );
  doc.text("Thank you for your purchase.", 20, receiptY + 26);

  const pageHeight = doc.internal.pageSize.height;

  doc.setDrawColor(212, 175, 55);
  doc.line(20, pageHeight - 25, 190, pageHeight - 25);

  doc.setFontSize(9);
  doc.setTextColor(80, 80, 80);
  doc.text("The Snack Merchant • Quality You Can Taste", 20, pageHeight - 18);
  doc.text("WhatsApp: 068 759 7884", 20, pageHeight - 12);
  doc.text("Email: info@thesnackmerchant.co.za", 20, pageHeight - 6);
  doc.text("Payment received. Thank you for supporting The Snack Merchant.", 95, pageHeight - 6);

  const bytes = doc.output("arraybuffer");
  return bytes;
};
self.onmessage = async ({ data }) => {
  try {
    const { kind, order, logoUrl } = data;
    if (!order || !["invoice", "receipt"].includes(kind)) throw new Error("Invalid PDF request.");
    let logoBytes;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(logoUrl, { signal: controller.signal });
      if (response.ok) logoBytes = new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      console.warn("Invoice logo unavailable:", error);
    } finally {
      clearTimeout(timer);
    }
    const bytes = (kind === "invoice" ? generateInvoicePDF : generateReceiptPDF)(order, logoBytes);
    self.postMessage({ ok: true, bytes }, [bytes]);
  } catch (error) {
    self.postMessage({ ok: false, error: error.message || "PDF generation failed." });
  }
};
