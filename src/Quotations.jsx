import { useEffect, useState } from "react";
import axios from "axios";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import "./Quotations.css";

const money = (value) => `R ${Number(value || 0).toFixed(2)}`;
const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const saToday = () => new Intl.DateTimeFormat('en-CA', {timeZone:'Africa/Johannesburg', year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const defaultExpiry = () => {
  const [y,m,d] = saToday().split('-').map(Number);
  return new Date(Date.UTC(y,m-1,d+7)).toISOString().slice(0,10);
};
const displayDate = value => {
  if (!value) return '';
  const match = String(value).match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : '';
};

const emptyItem = () => ({
  name: "",
  description: "",
  qty: 1,
  price: "",
  kind: "custom",
  stock_components: [],
});

const DEFAULT_QUOTATION_TERMS = [
  "1. QUOTATION VALIDITY: This quotation is valid until the date shown. Prices and availability may be reviewed after expiry.",
  "2. ACCEPTANCE: The customer must accept the quotation in writing. Acceptance confirms agreement with the quoted products, quantities, prices and these terms.",
  "3. DEPOSIT: The deposit percentage shown on this quotation is required to confirm the order. Procurement and preparation commence after the deposit has cleared, unless otherwise agreed in writing.",
  "4. BALANCE: The outstanding balance must be paid in full before collection or delivery, unless alternative written arrangements are agreed.",
  "5. STOCK AND SUBSTITUTIONS: Products may be ordered from suppliers after acceptance and deposit confirmation. Availability is subject to suppliers. Material substitutions require customer approval.",
  "6. LEAD TIMES: Preparation and delivery dates are confirmed after acceptance and deposit receipt, subject to stock availability and supplier lead times.",
  "7. CHANGES: Changes to quantities, contents or specifications after acceptance may affect price or delivery dates and require written agreement.",
  "8. CANCELLATIONS AND REFUNDS: Cancellation requests must be in writing. Any reasonable charges for costs actually incurred are subject to applicable South African law and consumer rights.",
  "9. DELIVERY AND COLLECTION: Arrangements will be confirmed with the customer. The delivery fee, if any, is stated on the quotation; free delivery applies only to the agreed arrangements.",
  "10. PRODUCT QUALITY: Products will be supplied in accordance with the agreed description and applicable quality requirements. Please report any concerns promptly.",
  "11. ALLERGENS: Products may contain or come into contact with peanuts, tree nuts, seeds, dairy, soy or other allergens. Notify us of any specific requirements before acceptance.",
  "12. PAYMENT REFERENCE: Use the quotation number as the payment reference and email proof of payment to sales@thesnackmerchant.co.za. Payment is confirmed only after verification.",
  "13. APPLICABLE LAW: These terms are subject to South African law and do not limit any rights provided by applicable consumer protection legislation."
].join("\n\n");

const emptyQuotation = () => ({
  customer_name: "",
  customer_phone: "",
  customer_email: "",
  customer_vat_number: "",
  items: [emptyItem()],
  delivery_fee: 0,
  discount_type: "None",
  discount_value: 0,
  valid_until: defaultExpiry(),
  deposit_percentage: 50,
  customer_notes: "",
  terms_and_conditions: DEFAULT_QUOTATION_TERMS,
});

export default function Quotations({ apiBaseUrl }) {
  const [quotations, setQuotations] = useState([]);
  const [form, setForm] = useState(emptyQuotation);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [noticeType, setNoticeType] = useState("info");
  const [authRequired, setAuthRequired] = useState(false);
  const [search, setSearch] = useState("");
  const [pendingStatus, setPendingStatus] = useState(null);
  const [statusReason, setStatusReason] = useState("");
  const [stockVariants, setStockVariants] = useState([]);
  const [stockSearch, setStockSearch] = useState("");
  const [stockError, setStockError] = useState("");
  const [emailDraft, setEmailDraft] = useState(null);


  const api = axios.create({
    baseURL: apiBaseUrl,
    withCredentials: true,
  });

  async function loadQuotations() {
    try {
      setBusy(true);
      const response = await api.get("/admin/quotations");
      setQuotations(response.data.quotations || []);
      setMessage("");
    } catch (error) {
      setMessage(
        error.response?.data?.error ||
          "Unable to load quotations."
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    loadQuotations();
  }, [apiBaseUrl]);

  useEffect(() => {
    let active = true;
    api.get("/admin/quotations/stock-catalogue")
      .then(({ data }) => { if (active) setStockVariants(data.items || []); })
      .catch(() => { if (active) setStockError("Stock catalogue unavailable. You can still create a manual quotation."); });
    return () => { active = false; };
  }, [apiBaseUrl]);

  function stockLabel(row) {
    return `${row.product_name || row.product_code || "Product"} · ${row.product_code || ""} · ${row.pack_size_value || ""}${row.pack_size_unit || ""}`;
  }
  function addStockItem(row) {
    const component = { variant_id: row.variant_id, product_code: row.product_code,
      name: row.product_name || row.product_code, size: `${row.pack_size_value || ""}${row.pack_size_unit || ""}`,
      qty_per_pack: 1 };
    setForm(current => ({ ...current, items: [...current.items.filter(i => i.name || i.price !== ""),
      { ...emptyItem(), kind: "stock", name: component.name, size: component.size,
        description: component.size, stock_components: [component] }] }));
  }
  function addComponent(index, row) {
    const component = { variant_id: row.variant_id, product_code: row.product_code,
      name: row.product_name || row.product_code, size: `${row.pack_size_value || ""}${row.pack_size_unit || ""}`,
      qty_per_pack: 1 };
    setForm(current => ({ ...current, items: current.items.map((item, i) => i === index ?
      { ...item, kind: "gift", stock_components: [...(item.stock_components || []), component] } : item) }));
  }
  function updateComponent(index, componentIndex, value) {
    setForm(current => ({ ...current, items: current.items.map((item, i) => i === index ?
      { ...item, stock_components: item.stock_components.map((c, j) => j === componentIndex ?
        { ...c, qty_per_pack: value } : c) } : item) }));
  }
  function removeComponent(index, componentIndex) {
    setForm(current => ({ ...current, items: current.items.map((item, i) => i === index ?
      { ...item, stock_components: (item.stock_components || []).filter((_, j) => j !== componentIndex) } : item) }));
  }
  const matchingStock = stockVariants.filter(row => stockLabel(row).toLowerCase().includes(stockSearch.toLowerCase())).slice(0, 60);

  function makePdf(quotation) {
    const doc = new jsPDF();
    const gold = [183, 142, 43];
    doc.setFillColor(17,17,17); doc.rect(0,0,210,35,"F");
    doc.setTextColor(...gold); doc.setFont("helvetica","bold"); doc.setFontSize(19);
    doc.text("THE SNACK MERCHANT",14,18);
    doc.setFontSize(10); doc.setTextColor(245,230,189); doc.text("CUSTOMER QUOTATION",14,27);
    doc.setTextColor(40,40,40); doc.setFontSize(10);
    doc.text(`Quotation: ${quotation.quotation_number}`,14,45);
    doc.text(`Date: ${displayDate(quotation.quotation_date)}`,14,51);
    doc.text(`Valid until: ${displayDate(quotation.valid_until)}`,14,57);
    doc.text(`Customer: ${quotation.customer_name}`,14,66);
    if (quotation.customer_phone) doc.text(`Phone: ${quotation.customer_phone}`,14,72);
    if (quotation.customer_email) doc.text(`Email: ${quotation.customer_email}`,14,78);
    if (quotation.customer_vat_number) doc.text(`VAT number: ${quotation.customer_vat_number}`,14,84);
    autoTable(doc,{ startY: 92, head:[["Item / Contents","Qty","Unit (R)","Total (R)"]],
      body:(quotation.items || []).map(i => [
        `${i.name}${i.size ? ` (${i.size})` : ""}${i.description ? `\n${i.description}` : ""}`,
        String(i.qty), Number(i.price).toFixed(2), (Number(i.qty)*Number(i.price)).toFixed(2)]),
      theme:"grid", headStyles:{fillColor:[17,17,17],textColor:gold},
      styles:{fontSize:9,cellPadding:3}, columnStyles:{0:{cellWidth:105}} });
    let y = doc.lastAutoTable.finalY + 9;
    const summary = [
      ["Subtotal",quotation.subtotal],["Discount",-Number(quotation.discount_amount || 0)],
      ["Delivery",quotation.delivery_fee],["TOTAL",quotation.total_amount],
      ["Deposit required",quotation.deposit_amount],
      ["Balance",Number(quotation.total_amount)-Number(quotation.deposit_amount)] ];
    summary.forEach(([label,value]) => { if(y>268){doc.addPage();y=20;}
      doc.setFont("helvetica",label==="TOTAL"?"bold":"normal");
      doc.text(label,120,y);doc.text(money(value),195,y,{align:"right"});y+=7; });
    // Keep customer notes with the financial summary on the first page where space permits.
    if (quotation.customer_notes) {
      const noteLines = doc.splitTextToSize(String(quotation.customer_notes), 180);
      if (y + noteLines.length * 5 + 12 > 275) { doc.addPage(); y = 20; }
      doc.setFontSize(10); doc.setTextColor(40, 40, 40);
      doc.setFont("helvetica", "bold"); doc.text("Customer notes", 14, y); y += 6;
      doc.setFont("helvetica", "normal"); doc.text(noteLines, 14, y); y += noteLines.length * 5 + 7;
    }

    // Compact A4 legal page: keep the terms and signature section together where possible.
    // 8.2pt text, 1.1 line-height and 2mm between clauses; no content is truncated.
    const legalHeader = () => {
      doc.setFillColor(17, 17, 17); doc.rect(0, 0, 210, 27, "F");
      doc.setTextColor(...gold); doc.setFont("helvetica", "bold"); doc.setFontSize(14);
      doc.text("TERMS AND CONDITIONS", 14, 17);
    };
    doc.addPage();
    legalHeader();
    let termsY = 34;
    const termsText = String(quotation.terms_and_conditions || DEFAULT_QUOTATION_TERMS);
    const paragraphs = termsText.split(/\n\s*\n|\n(?=\d{1,2}\.\s)/).map(p => p.trim()).filter(Boolean);
    const termsFontSize = 8.2;
    const termsLineHeight = 3.2; // mm, approximately 1.1 line spacing at 8.2pt
    const termsGap = 2; // mm after each clause
    doc.setFont("helvetica", "normal"); doc.setFontSize(termsFontSize);
    for (let index = 0; index < paragraphs.length; index++) {
      const paragraph = paragraphs[index];
      const lines = doc.splitTextToSize(paragraph, 182);
      const needed = lines.length * termsLineHeight + termsGap;
      // Reserve acceptance space on the last legal page when possible.
      if (termsY + needed > 273) {
        doc.addPage(); legalHeader(); termsY = 34;
      }
      doc.setFont("helvetica", "normal"); doc.setFontSize(termsFontSize); doc.setTextColor(45, 45, 45);
      lines.forEach((line, lineIndex) => doc.text(line, 14, termsY + lineIndex * termsLineHeight));
      termsY += needed;
    }

    // Acceptance is printed for physical signature; no online acceptance is implied.
    if (termsY + 64 > 273) { doc.addPage(); legalHeader(); termsY = 34; }
    termsY += 4;
    doc.setDrawColor(...gold); doc.line(14, termsY, 196, termsY); termsY += 10;
    doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(30, 30, 30);
    doc.text("CUSTOMER ACCEPTANCE", 14, termsY); termsY += 8;
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    const acceptance = `I/we accept quotation ${quotation.quotation_number || ""} for ${money(quotation.total_amount)} and agree to the quoted products, quantities, prices and terms and conditions.`;
    const acceptanceLines = doc.splitTextToSize(acceptance, 182);
    doc.text(acceptanceLines, 14, termsY); termsY += acceptanceLines.length * 4.4 + 9;
    doc.setFontSize(9);
    doc.text("Authorised representative / name and designation:", 14, termsY);
    doc.line(101, termsY + 1, 195, termsY + 1); termsY += 13;
    doc.text("Signature:", 14, termsY); doc.line(37, termsY + 1, 115, termsY + 1);
    doc.text("Date:", 124, termsY); doc.line(137, termsY + 1, 195, termsY + 1);
    termsY += 12;
    doc.setTextColor(90, 90, 90); doc.setFontSize(8);
    doc.text("Please return the signed quotation to sales@thesnackmerchant.co.za.", 14, termsY);
    const pages=doc.internal.getNumberOfPages();
    for(let page=1;page<=pages;page++){doc.setPage(page);doc.setFontSize(8);doc.setTextColor(100);
      doc.text("www.thesnackmerchant.co.za | sales@thesnackmerchant.co.za | 068 759 7884",105,288,{align:"center"});}
    return doc;
  }
  function downloadPdf(quotation) {
    const previewTab = window.open("", "_blank");
    if (!previewTab) {
      setMessage("Your browser blocked the PDF tab. Allow pop-ups for this site and try again.");
      return;
    }
    try {
      const pdfBlob = makePdf(quotation).output("blob");
      const pdfUrl = URL.createObjectURL(pdfBlob);
      previewTab.location.replace(pdfUrl);
      window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 300000);
    } catch (error) {
      previewTab.close();
      setMessage("The quotation PDF could not be opened. Please try again.");
    }
  }
  async function sendQuoteEmail() {
    if (!emailDraft) return;
    try { setBusy(true);
      const pdf = makePdf(emailDraft.quotation).output("datauristring").split(",")[1];
      await api.post(`/admin/quotations/${emailDraft.quotation.id}/email`,
        { to: emailDraft.to, cc: emailDraft.cc, subject: emailDraft.subject, message: emailDraft.message, pdf_base64: pdf });
      setEmailDraft(null); await loadQuotations(); setMessage("Quotation email sent successfully.");
    } catch (error) { setMessage(error.response?.data?.error || "Email could not be sent. Download the PDF and send it manually."); }
    finally { setBusy(false); }
  }

  function updateField(field, value) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function updateItem(index, field, value) {
    setForm((current) => ({
      ...current,
      items: current.items.map((item, i) =>
        i === index ? { ...item, [field]: value } : item
      ),
    }));
  }

  const subtotal = form.items.reduce(
    (sum, item) =>
      sum + Number(item.qty || 0) * Number(item.price || 0),
    0
  );

  const discountValue = Number(form.discount_value || 0);
  const discount = form.discount_type === "Percentage"
    ? roundMoney(subtotal * discountValue / 100)
    : form.discount_type === "Fixed Amount" ? roundMoney(discountValue) : 0;
  const total = roundMoney(subtotal - discount + Number(form.delivery_fee || 0));
  const deposit =
    total * Number(form.deposit_percentage || 0) / 100;

  function startNew() {
    setNoticeType("info");
    setAuthRequired(false);
    setForm(emptyQuotation());
    setEditingId(null);
    setShowForm(true);
    setMessage("");
  }

  function editQuotation(quotation) {
    setForm({
      customer_name: quotation.customer_name || "",
      customer_phone: quotation.customer_phone || "",
      customer_email: quotation.customer_email || "",
      customer_vat_number: quotation.customer_vat_number || "",
      items: (quotation.items || [emptyItem()]).map(item => ({ ...emptyItem(), ...item, stock_components: item.stock_components || [] })),
      delivery_fee: quotation.delivery_fee || 0,
      discount_type: quotation.discount_type || "None",
      discount_value: quotation.discount_value ?? 0,
      valid_until: String(quotation.valid_until || defaultExpiry()).slice(0, 10),
      deposit_percentage: quotation.deposit_percentage ?? 50,
      customer_notes: quotation.customer_notes || "",
      terms_and_conditions: quotation.terms_and_conditions || "",
    });
    setEditingId(quotation.id);
    setShowForm(true);
    setMessage("");
  }

  function duplicateQuotation(quotation) {
    editQuotation(quotation);
    setEditingId(null);
    setMessage(`Creating a new draft based on ${quotation.quotation_number}. Save to assign a new quotation number.`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveQuotation(event) {
    event.preventDefault();
    setAuthRequired(false);
    setNoticeType("error");

    if (!form.customer_name.trim()) {
      setMessage("Customer name is required.");
      return;
    }

    if (
      form.items.some(
        (item) =>
          !item.name.trim() ||
          Number(item.qty) <= 0 ||
          item.price === "" ||
          Number(item.price) < 0
      )
    ) {
      setMessage("Complete all quotation item names, quantities and prices.");
      return;
    }

    if (form.discount_type === "Percentage" && (discountValue < 0 || discountValue > 100)) {
      setMessage("Percentage discount must be between 0 and 100.");
      return;
    }
    if (form.discount_type === "Fixed Amount" && (discountValue < 0 || discountValue > subtotal)) {
      setMessage("Fixed discount cannot exceed the subtotal.");
      return;
    }
    if (!Number.isFinite(total) || total < 0) {
      setMessage("Check the quotation amounts.");
      return;
    }

    try {
      setBusy(true);
      setMessage("");

      if (form.items.some(item => (item.stock_components || []).some(c => !Number.isSafeInteger(Number(c.qty_per_pack)) || Number(c.qty_per_pack) <= 0))) {
        setMessage("Stock component quantities must be positive whole numbers per pack."); return;
      }
      const payload = {
        ...form,
        valid_until: undefined,
        items: form.items.map((item) => ({
          ...item,
          qty: Number(item.qty),
          price: Number(item.price),
          stock_components: (item.stock_components || []).map(c => ({ ...c, qty_per_pack: Number(c.qty_per_pack) })),
        })),
        delivery_fee: Number(form.delivery_fee),
        discount_value: form.discount_type === "None" ? 0 : Number(form.discount_value),
        deposit_percentage: Number(form.deposit_percentage),
      };

      // Check the existing Admin session before attempting to save. This does not
      // authenticate automatically and never bypasses the server-side guard.
      const session = await api.get("/admin-auth/session", { headers: { "Cache-Control": "no-store" } });
      if (session.data?.authenticated !== true) {
        setAuthRequired(true);
        setMessage("Your Admin login has expired. The quotation is still on this screen. Log in as Admin again, then click Save Quotation.");
        return;
      }

      const response = editingId
        ? await api.patch(
            `/admin/quotations/${editingId}`,
            payload
          )
        : await api.post("/admin/quotations", payload);

      setShowForm(false);
      setEditingId(null);
      setAuthRequired(false);
      setNoticeType("success");
      setMessage(`Quotation ${response.data.quotation.quotation_number} saved successfully as a draft.`);
      // Refreshing the register must not erase the success confirmation.
      try {
        const list = await api.get("/admin/quotations");
        setQuotations(list.data.quotations || []);
      } catch (_) {
        setMessage(`Quotation ${response.data.quotation.quotation_number} saved. The register could not refresh; use Refresh Quotations later.`);
      }
    } catch (error) {
      if (error.response?.status === 401) {
        setAuthRequired(true);
        setMessage("Your Admin login has expired. Your quotation is still on this screen. Log in as Admin again, then click Save Quotation.");
      } else {
        setMessage(error.response?.data?.error || "Unable to save quotation. Please try again.");
      }
      setNoticeType("error");
    } finally {
      setBusy(false);
    }
  }

  async function confirmStatusChange() {
    if (!pendingStatus) return;
    const { quotation, status } = pendingStatus;
    try {
      setBusy(true);
      await api.patch(`/admin/quotations/${quotation.id}/status`, { status, reason: statusReason.trim() });
      setPendingStatus(null);
      setStatusReason("");
      await loadQuotations();
      setMessage(`Quotation updated to ${status}.`);
    } catch (error) {
      setMessage(error.response?.data?.error || "Unable to update quotation status.");
      setPendingStatus(null);
    } finally {
      setBusy(false);
    }
  }

  function changeStatus(quotation, status) {
    setStatusReason("");
    setPendingStatus({ quotation, status });
  }


  const filtered = quotations.filter((quotation) => {
    const value = [
      quotation.quotation_number,
      quotation.customer_name,
      quotation.customer_email,
      quotation.status,
    ].join(" ").toLowerCase();

    return value.includes(search.toLowerCase());
  });

  return (
    <section className="tsm-quotations-panel">
      <div className="tsm-quote-header">
        <h2>Quotations Register</h2>

        <div className="tsm-quote-actions">
          <button type="button" onClick={loadQuotations} disabled={busy}>
            Refresh Quotations
          </button>

          <button type="button" onClick={startNew} disabled={busy}>
            + Create Quotation
          </button>
        </div>
      </div>

      {message && (
        <div className={`tsm-quote-notice tsm-quote-notice--${noticeType}`} role={noticeType === "error" ? "alert" : "status"}>
          <strong>{noticeType === "success" ? "Quotation Saved" : authRequired ? "Admin Login Required" : noticeType === "error" ? "Quotation Notice" : "Quotation Information"}</strong>
          <p>{message}</p>
          {authRequired && <p className="tsm-quote-notice-hint">Use the Customer App's existing Admin login. Do not refresh this page while your quotation is unsaved.</p>}
          <button type="button" className="tsm-quote-notice-close" onClick={() => setMessage("")} aria-label="Dismiss notification">Close</button>
        </div>
      )}

      {showForm && (
        <form className="tsm-quote-form" onSubmit={saveQuotation}>
          <div className="tsm-quote-form-header">
            <h3>
              {editingId ? "Edit Quotation" : "Create Quotation"}
            </h3>
            <span>The Snack Merchant</span>
          </div>

          <div className="tsm-quote-grid">
            <label>
              Customer Name *
              <input
                required
                value={form.customer_name}
                onChange={(e) =>
                  updateField("customer_name", e.target.value)
                }
              />
            </label>

            <label>
              Phone
              <input
                value={form.customer_phone}
                onChange={(e) =>
                  updateField("customer_phone", e.target.value)
                }
              />
            </label>

            <label>
              Email
              <input
                type="email"
                value={form.customer_email}
                onChange={(e) =>
                  updateField("customer_email", e.target.value)
                }
              />
            </label>

            <label>
              Customer VAT Number
              <input
                value={form.customer_vat_number}
                onChange={(e) =>
                  updateField("customer_vat_number", e.target.value)
                }
              />
            </label>
          </div>
          <p className="tsm-quote-date-info">Quotation date is set automatically when saved (South African time). Valid for 7 calendar days.</p>

          <h3>Quotation Items</h3>
          <div className="tsm-quote-stock-picker">
            <label>Search existing stock products (optional)
              <input type="search" value={stockSearch} onChange={e => setStockSearch(e.target.value)}
                placeholder="Search product, code or pack size..." />
            </label>
            {stockError && <p>{stockError}</p>}
            {stockSearch && <div className="tsm-quote-stock-results">
              {matchingStock.map(row => <div className="tsm-quote-stock-result" key={row.variant_id}>
                <span>{stockLabel(row)} · MAIN: {row.quantity_on_hand ?? "?"}</span>
                <button type="button" onClick={() => {addStockItem(row);setStockSearch("");}}>Add as item</button>
              </div>)}
              {!matchingStock.length && <p>No matching stock variants.</p>}
            </div>}
            <p className="tsm-quote-help">Retail selling price remains editable. Stock is not reserved or deducted by a quotation.</p>
          </div>

          {form.items.map((item, index) => (
            <div
              key={index}
              style={{
                border: "1px solid #d4af37",
                borderRadius: "8px",
                padding: "12px",
                marginBottom: "12px",
              }}
            >
              <div className="tsm-quote-kind">
                <label>Item Type
                  <select value={item.kind || "custom"} onChange={e => updateItem(index,"kind",e.target.value)}>
                    <option value="custom">Custom / Non-stock</option>
                    <option value="stock">Existing stock product</option>
                    <option value="gift">Gift pack (multiple stock components)</option>
                  </select>
                </label>
              </div>
              <label>
                Item / Gift Pack Name *
                <input
                  required
                  value={item.name}
                  onChange={(e) =>
                    updateItem(index, "name", e.target.value)
                  }
                />
              </label>

              <label>
                Detailed Description / Pack Contents
                <textarea
                  rows={4}
                  value={item.description}
                  onChange={(e) =>
                    updateItem(index, "description", e.target.value)
                  }
                  placeholder="Example: 500ml water, 500ml mango juice, 100g mixed nuts..."
                />
              </label>

              <div className="tsm-quote-grid">
                <label>
                  Quantity *
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={item.qty}
                    onChange={(e) =>
                      updateItem(index, "qty", e.target.value)
                    }
                  />
                </label>

                <label>
                  Unit Selling Price (R) *
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={item.price}
                    onChange={(e) =>
                      updateItem(index, "price", e.target.value)
                    }
                  />
                </label>
              </div>

              {(item.kind === "gift" || item.kind === "stock") && <div className="tsm-quote-components">
                <strong>Linked stock components (per quoted item / pack)</strong>
                {(item.stock_components || []).map((component, j) => <div className="tsm-quote-component" key={`${component.variant_id}-${j}`}>
                  <span>{component.name} · {component.size}</span>
                  <label>Qty per pack<input type="number" min="1" step="1" value={component.qty_per_pack}
                    onChange={e => updateComponent(index,j,e.target.value)} /></label>
                  <span>Total: {Number(item.qty || 0)*Number(component.qty_per_pack || 0)}</span>
                  <button type="button" onClick={() => removeComponent(index,j)}>Remove</button>
                </div>)}
                {item.kind === "gift" && <label>Add a component
                  <select value="" onChange={e => { const row=stockVariants.find(r=>r.variant_id===e.target.value);if(row)addComponent(index,row); }}>
                    <option value="">Choose stock variant...</option>
                    {stockVariants.map(row => <option key={row.variant_id} value={row.variant_id}>{stockLabel(row)}</option>)}
                  </select>
                </label>}
                {!item.stock_components?.length && <p className="tsm-quote-help">No stock components linked yet.</p>}
              </div>}
              <p>
                <strong>
                  Line Total: {money(Number(item.qty) * Number(item.price))}
                </strong>
              </p>

              {form.items.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    updateField(
                      "items",
                      form.items.filter((_, i) => i !== index)
                    )
                  }
                >
                  Remove Item
                </button>
              )}
            </div>
          ))}

          <button
            type="button"
            onClick={() =>
              updateField("items", [...form.items, emptyItem()])
            }
          >
            + Add Item
          </button>

          <div className="tsm-quote-grid">
            <label>
              Discount Type
              <select value={form.discount_type} onChange={(e) => {
                setForm((current) => ({ ...current, discount_type: e.target.value, discount_value: 0 }));
              }}>
                <option value="None">No Discount</option>
                <option value="Percentage">Percentage (%)</option>
                <option value="Fixed Amount">Fixed Amount (R)</option>
              </select>
            </label>
            {form.discount_type !== "None" && (
              <label>
                {form.discount_type === "Percentage" ? "Discount (%)" : "Discount (R)"}
                <input type="number" min="0" step="0.01"
                  max={form.discount_type === "Percentage" ? 100 : subtotal}
                  value={form.discount_value}
                  onChange={(e) => updateField("discount_value", e.target.value)} />
              </label>
            )}
          </div>

          <div className="tsm-quote-grid">
            <label>
              Delivery Fee (R)
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.delivery_fee}
                onChange={(e) =>
                  updateField("delivery_fee", e.target.value)
                }
              />
            </label>

            <label>
              Deposit Percentage (%)
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                value={form.deposit_percentage}
                onChange={(e) =>
                  updateField("deposit_percentage", e.target.value)
                }
              />
            </label>
          </div>

          <div style={{ padding: "12px", margin: "12px 0" }}>
            <p>Subtotal: {money(subtotal)}</p>
            <p>Discount: -{money(discount)}</p>
            <p>Delivery: {money(form.delivery_fee)}</p>
            <h3>Total: {money(total)}</h3>
            <p>Deposit Required: {money(deposit)}</p>
            <p>Balance: {money(total - deposit)}</p>
          </div>

          <label>
            Customer Notes
            <textarea
              rows={3}
              value={form.customer_notes}
              onChange={(e) =>
                updateField("customer_notes", e.target.value)
              }
            />
          </label>

          <label>
            Terms and Conditions
            <textarea
              rows={9}
              value={form.terms_and_conditions}
              onChange={(e) =>
                updateField("terms_and_conditions", e.target.value)
              }
            />
          </label>
          <button type="button" onClick={() => updateField("terms_and_conditions", DEFAULT_QUOTATION_TERMS)}>
            Use Standard Terms (replaces text above)
          </button>

          <div
            style={{
              display: "flex",
              gap: "10px",
              marginTop: "16px",
              flexWrap: "wrap",
            }}
          >
            <button type="submit" disabled={busy}>
              {busy ? "Saving..." : "Save Quotation"}
            </button>

            <button
              type="button"
              onClick={() => setShowForm(false)}
              disabled={busy}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div style={{ margin: "16px 0" }}>
        <input
          type="search"
          placeholder="Search quotation, customer or status..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: "100%", maxWidth: "450px" }}
        />
      </div>

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th>Quotation</th>
              <th>Customer</th>
              <th>Date</th>
              <th>Valid Until</th>
              <th>Total</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>

          <tbody>
            {filtered.map((quotation) => (
              <tr key={quotation.id}>
                <td>{quotation.quotation_number}</td>
                <td>{quotation.customer_name}</td>
                <td>{displayDate(quotation.quotation_date)}</td>
                <td>{displayDate(quotation.valid_until)}</td>
                <td>{money(quotation.total_amount)}</td>
                <td>{quotation.status}</td>
                <td>
                  <button type="button" onClick={() => downloadPdf(quotation)} disabled={busy}>PDF</button>{" "}
                  <button type="button" disabled={busy || !quotation.customer_email}
                    onClick={() => setEmailDraft({ quotation, to: quotation.customer_email || "", cc: "",
                      subject: `Quotation ${quotation.quotation_number} - The Snack Merchant`,
                      message: `Dear ${quotation.customer_name},\n\nPlease find your quotation attached.` })}>Email</button>{" "}
                  <button type="button" onClick={() => duplicateQuotation(quotation)} disabled={busy}>
                    Duplicate
                  </button>{" "}
                  {quotation.status === "Draft" && (
                    <>
                      <button
                        type="button"
                        onClick={() => editQuotation(quotation)}
                        disabled={busy}
                      >
                        Edit
                      </button>{" "}
                      <button
                        type="button"
                        onClick={() =>
                          changeStatus(quotation, "Sent")
                        }
                        disabled={busy}
                      >
                        Mark Sent
                      </button>{" "}
                    </>
                  )}

                  {["Draft", "Sent"].includes(quotation.status) && (
                    <button
                      type="button"
                      onClick={() =>
                        changeStatus(quotation, "Cancelled")
                      }
                      disabled={busy}
                    >
                      Cancel Quote
                    </button>
                  )}
                </td>
              </tr>
            ))}

            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", padding: 20 }}>
                  No quotations found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {emailDraft && <div className="tsm-quote-modal-backdrop"><div className="tsm-quote-email-modal" role="dialog" aria-modal="true">
        <h3>Email quotation {emailDraft.quotation.quotation_number}</h3>
        <label>To (required)<input type="text" inputMode="email" placeholder="name@example.com, another@example.com" value={emailDraft.to} onChange={e=>setEmailDraft(d=>({...d,to:e.target.value}))}/></label>
        <label>CC (optional)<input type="text" inputMode="email" placeholder="name@example.com, another@example.com" value={emailDraft.cc || ""} onChange={e=>setEmailDraft(d=>({...d,cc:e.target.value}))}/></label>
        <p style={{margin:"-4px 0 8px",fontSize:12,opacity:.8}}>Separate multiple email addresses with commas or semicolons.</p>
        <label>Subject<input value={emailDraft.subject} onChange={e=>setEmailDraft(d=>({...d,subject:e.target.value}))}/></label>
        <label>Message<textarea rows="7" value={emailDraft.message} onChange={e=>setEmailDraft(d=>({...d,message:e.target.value}))}/></label>
        <p>Branded quotation PDF will be attached.</p>
        <div className="tsm-quote-actions"><button type="button" onClick={()=>setEmailDraft(null)} disabled={busy}>Cancel</button>
          <button type="button" onClick={sendQuoteEmail} disabled={busy || !emailDraft.to.trim()}>{busy?"Sending...":"Send Email"}</button></div>
      </div></div>}
      {pendingStatus && (
        <div role="presentation" style={{ position: "fixed", inset: 0, zIndex: 9999,
          background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center",
          justifyContent: "center", padding: 16 }}>
          <div role="dialog" aria-modal="true" aria-labelledby="tsm-quote-confirm-title"
            style={{ background: "#fffaf0", color: "#302515", border: "2px solid #d4af37",
              borderRadius: 12, padding: 24, width: "100%", maxWidth: 440,
              boxShadow: "0 12px 32px rgba(0,0,0,.3)" }}>
            <h3 id="tsm-quote-confirm-title">Confirm Quotation Status</h3>
            <p>Change <strong>{pendingStatus.quotation.quotation_number}</strong> to <strong>{pendingStatus.status}</strong>?</p>
            {pendingStatus.status === "Cancelled" && <label style={{display:"block",marginBottom:12}}>Reason (required)
              <textarea rows={3} value={statusReason} onChange={e=>setStatusReason(e.target.value)} style={{width:"100%",boxSizing:"border-box",marginTop:6}} placeholder="Reason for cancellation" />
            </label>}
            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button type="button" disabled={busy} onClick={() => setPendingStatus(null)}>Go Back</button>
              <button type="button" disabled={busy} onClick={confirmStatusChange}>
                {busy ? "Updating..." : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
