module.exports = function registerQuotationRoutes(app, pool, requireAdminAuth, dependencies = {}) {
  const { fetchStockAvailability, resend } = dependencies;
  const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const dateOnly = (date) => date.toISOString().slice(0, 10);
  const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T12:00:00Z')) && dateOnly(new Date(value + 'T12:00:00Z')) === value;

  function errorResponse(res, error) {
    console.error('Quotation error:', error);
    return res.status(500).json({ success: false, error: 'Unable to complete quotation request.' });
  }

  function validateQuotation(body) {
    const customerName = String(body.customer_name || '').trim();
    if (!customerName) throw new Error('Customer name is required.');
    if (!Array.isArray(body.items) || !body.items.length) throw new Error('At least one quotation item is required.');

    let subtotal = 0;
    const items = body.items.map((item) => {
      const name = String(item.name || '').trim();
      const qty = Number(item.qty);
      const price = Number(item.price);
      if (!name || !Number.isSafeInteger(qty) || qty <= 0 || item.price === '' || item.price == null || !Number.isFinite(price) || price < 0 || roundMoney(price) !== price) {
        throw new Error('Each item needs a name, positive whole-number quantity and valid price (maximum two decimals).');
      }
      const lineTotal = roundMoney(qty * price);
      subtotal = roundMoney(subtotal + lineTotal);
      if (!Number.isFinite(subtotal) || !Number.isFinite(lineTotal)) throw new Error('Quotation amount is too large.');
      const kind = ['custom','stock','gift'].includes(item.kind) ? item.kind : 'custom';
      const components = Array.isArray(item.stock_components) ? item.stock_components.map(c => {
        const variantId = String(c.variant_id || '');
        const perPack = Number(c.qty_per_pack);
        if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(variantId) || !Number.isSafeInteger(perPack) || perPack <= 0)
          throw new Error('Invalid stock component variant or quantity.');
        return { variant_id: variantId, product_code: String(c.product_code || ''),
          name: String(c.name || ''), size: String(c.size || ''), qty_per_pack: perPack };
      }) : [];
      if (kind === 'stock' && components.length !== 1) throw new Error('Stock items require exactly one linked stock variant.');
      if (kind === 'gift' && !components.length) throw new Error('Gift packs require at least one stock component.');
      return { name, description: String(item.description || '').trim(), size: String(item.size || ''),
        kind, stock_components: components, qty, price, line_total: lineTotal };
    });

    const discountType = String(body.discount_type || 'None');
    const discountValue = Number(body.discount_value ?? 0);
    if (!['None', 'Percentage', 'Fixed Amount'].includes(discountType) || !Number.isFinite(discountValue) || discountValue < 0 || (discountType === 'Percentage' && discountValue > 100) || (discountType === 'Fixed Amount' && discountValue > subtotal)) {
      throw new Error('Invalid discount. Fixed discounts cannot exceed the subtotal.');
    }
    if (roundMoney(discountValue) !== discountValue) throw new Error('Discounts may have at most two decimal places.');
    const appliedDiscountValue = discountType === 'None' ? 0 : discountValue;
    const discountAmount = discountType === 'Percentage'
      ? roundMoney(subtotal * appliedDiscountValue / 100)
      : discountType === 'Fixed Amount' ? roundMoney(appliedDiscountValue) : 0;

    const deliveryFee = Number(body.delivery_fee ?? 0);
    const depositPercentage = Number(body.deposit_percentage ?? 50);
    if (!Number.isFinite(deliveryFee) || deliveryFee < 0 || roundMoney(deliveryFee) !== deliveryFee || !Number.isFinite(depositPercentage) || depositPercentage < 0 || depositPercentage > 100) {
      throw new Error('Invalid delivery fee or deposit percentage.');
    }

    const validUntil = body.valid_until == null || body.valid_until === '' ? null : String(body.valid_until);
    if (validUntil && !validDate(validUntil)) throw new Error('Select a valid quotation expiry date.');
    const totalAmount = roundMoney(subtotal - discountAmount + deliveryFee);
    if (!Number.isFinite(totalAmount)) throw new Error('Quotation total is too large.');
    return {
      customer_name: customerName,
      customer_phone: String(body.customer_phone || '').trim(),
      customer_email: String(body.customer_email || '').trim(),
      customer_vat_number: String(body.customer_vat_number || '').trim(),
      items,
      stock_components: Array.isArray(body.stock_components) ? body.stock_components : [],
      subtotal,
      discount_type: discountType,
      discount_value: appliedDiscountValue,
      discount_amount: discountAmount,
      delivery_fee: roundMoney(deliveryFee),
      total_amount: totalAmount,
      deposit_percentage: depositPercentage,
      deposit_amount: roundMoney(totalAmount * depositPercentage / 100),
      valid_until: validUntil,
      customer_notes: String(body.customer_notes || ''),
      terms_and_conditions: String(body.terms_and_conditions || ''),
    };
  }

  app.get('/admin/quotations/stock-catalogue', requireAdminAuth, async (_req, res) => {
    try {
      if (!fetchStockAvailability) return res.status(503).json({success:false,error:'Stock catalogue not configured.'});
      const data = await fetchStockAvailability();
      const items = (data.items || []).filter(row => row.variant_id && row.is_active).map(row => ({
        variant_id: row.variant_id, product_code: row.product_code,
        product_name: row.product_name || row.name || row.product_code,
        pack_size_value: row.pack_size_value, pack_size_unit: row.pack_size_unit,
        quantity_on_hand: row.quantity_on_hand
      }));
      return res.json({success:true,items});
    } catch (error) { console.error('Quotation stock catalogue error:',error.message);
      return res.status(503).json({success:false,error:'Stock catalogue temporarily unavailable.'}); }
  });

  app.post('/admin/quotations/:id/email', requireAdminAuth, async (req,res) => {
    try {
      if (!resend) return res.status(503).json({success:false,error:'Email service unavailable.'});
      const {to,cc,subject,message,pdf_base64} = req.body || {};
      const parseAddresses = (value) => {
        if (typeof value !== 'string' || value.length > 2000) return null;
        const addresses = value.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
        if (addresses.length > 20 || addresses.some(a => !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(a))) return null;
        return addresses;
      };
      const toAddresses = parseAddresses(to);
      const ccAddresses = parseAddresses(cc == null ? '' : cc);
      if (!toAddresses || !toAddresses.length || !ccAddresses ||
          (toAddresses.length + ccAddresses.length > 20) ||
          !subject || String(subject).length > 180 || String(message||'').length > 8000)
        return res.status(400).json({success:false,error:'Enter valid To and CC email addresses (comma-separated), and a valid subject and message.'});
      const seen = new Set();
      const uniqueAddresses = (list) => list.filter(address => {
        const key = address.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key); return true;
      });
      const recipientsTo = uniqueAddresses(toAddresses);
      const recipientsCc = uniqueAddresses(ccAddresses);
      if (typeof pdf_base64 !== 'string' || pdf_base64.length>5000000 || !/^[A-Za-z0-9+/=]+$/.test(pdf_base64))
        return res.status(400).json({success:false,error:'Valid quotation PDF required.'});
      const result = await pool.query('SELECT * FROM public.quotations WHERE id=$1',[req.params.id]);
      if (!result.rowCount) return res.status(404).json({success:false,error:'Quotation not found.'});
      const quote = result.rows[0];
      if (quote.status === 'Cancelled') return res.status(409).json({success:false,error:'Cancelled quotations cannot be emailed.'});
      const attachment = Buffer.from(pdf_base64,'base64');
      if (attachment.length>3500000 || attachment.subarray(0,5).toString() !== '%PDF-')
        return res.status(400).json({success:false,error:'Invalid PDF attachment.'});
      const escape = value => String(value||'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
      const sent = await resend.emails.send({
        from:'The Snack Merchant <sales@thesnackmerchant.co.za>',to:recipientsTo, ...(recipientsCc.length ? {cc:recipientsCc} : {}),
        subject:String(subject),html:`
          <div style="font-family:Arial,sans-serif;color:#222;line-height:1.55;white-space:pre-line">${escape(message)}</div>
          <div style="font-family:Arial,sans-serif;color:#222;line-height:1.55;margin-top:24px">
            Kind regards,<br><br>
            <strong>Sales Team<br>The Snack Merchant</strong><br><br>
            Sales Enquiries &bull; Product Information &bull; Quotations &bull; Customer Orders<br><br>
            🌐 <a href="https://www.thesnackmerchant.co.za">www.thesnackmerchant.co.za</a><br>
            ✉️ <a href="mailto:sales@thesnackmerchant.co.za">sales@thesnackmerchant.co.za</a><br><br>
            📱 WhatsApp: <a href="https://wa.me/27687597884">+27 68 759 7884</a><br>
            🚚 Nationwide Delivery<br>
            📍 Collection Available in Centurion<br><br>
            Follow us on Facebook: <a href="https://www.facebook.com/TheSnackMerchantSA">The Snack Merchant SA</a>
          </div>` ,
        attachments:[{filename:`${quote.quotation_number}.pdf`,content:attachment}]
      });
      if (sent.error) throw new Error(sent.error.message || 'Email provider rejected request');
      await pool.query("UPDATE public.quotations SET status='Sent',updated_at=NOW() WHERE id=$1 AND status='Draft'",[quote.id]);
      return res.json({success:true});
    } catch (error) {console.error('Quotation email failed:',error.message);
      return res.status(502).json({success:false,error:'Unable to send quotation email. Download the PDF to send manually.'});}
  });

  app.get('/admin/quotations', requireAdminAuth, async (_req, res) => {
    try {
      const result = await pool.query('SELECT * FROM public.quotations ORDER BY created_at DESC, id DESC');
      return res.json({ success: true, quotations: result.rows });
    } catch (error) { return errorResponse(res, error); }
  });

  app.get('/admin/quotations/:id', requireAdminAuth, async (req, res) => {
    try {
      const result = await pool.query('SELECT * FROM public.quotations WHERE id = $1', [req.params.id]);
      if (!result.rows.length) return res.status(404).json({ success: false, error: 'Quotation not found.' });
      return res.json({ success: true, quotation: result.rows[0] });
    } catch (error) { return errorResponse(res, error); }
  });

  app.post('/admin/quotations', requireAdminAuth, async (req, res) => {
    let quotation;
    try { quotation = validateQuotation(req.body); }
    catch (error) { return res.status(400).json({ success: false, error: error.message }); }

    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const sequence = await client.query("SELECT nextval('public.quotation_number_seq') AS number");
      const number = Number(sequence.rows[0].number);
      const quotationYear = new Intl.DateTimeFormat('en-US',{timeZone:'Africa/Johannesburg',year:'numeric'}).format(new Date());
      const quotationNumber = `TSM-QT-${quotationYear}-${String(number).padStart(6, '0')}`;
      const result = await client.query(
        `INSERT INTO public.quotations (
          quotation_number, customer_name, customer_phone, customer_email, customer_vat_number,
          items, stock_components, subtotal, discount_type, discount_value, discount_amount,
          delivery_fee, total_amount, deposit_percentage, deposit_amount, quotation_date, valid_until,
          customer_notes, terms_and_conditions
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,
          (NOW() AT TIME ZONE 'Africa/Johannesburg')::date,(NOW() AT TIME ZONE 'Africa/Johannesburg')::date + 7,$16,$17
        ) RETURNING *`,
        [quotationNumber, quotation.customer_name, quotation.customer_phone, quotation.customer_email,
          quotation.customer_vat_number, JSON.stringify(quotation.items), JSON.stringify(quotation.stock_components),
          quotation.subtotal, quotation.discount_type, quotation.discount_value, quotation.discount_amount,
          quotation.delivery_fee, quotation.total_amount, quotation.deposit_percentage, quotation.deposit_amount,
          quotation.customer_notes, quotation.terms_and_conditions]
      );
      await client.query('COMMIT');
      return res.status(201).json({ success: true, quotation: result.rows[0] });
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch (_) { /* preserve original error */ } }
      return errorResponse(res, error);
    } finally { if (client) client.release(); }
  });

  app.patch('/admin/quotations/:id', requireAdminAuth, async (req, res) => {
    let quotation;
    try { quotation = validateQuotation(req.body); }
    catch (error) { return res.status(400).json({ success: false, error: error.message }); }
    try {
      const result = await pool.query(
        `UPDATE public.quotations SET
          customer_name=$1, customer_phone=$2, customer_email=$3, customer_vat_number=$4,
          items=$5, stock_components=$6, subtotal=$7, discount_type=$8,
          discount_value=$9, discount_amount=$10, delivery_fee=$11, total_amount=$12,
          deposit_percentage=$13, deposit_amount=$14,
          quotation_date=(NOW() AT TIME ZONE 'Africa/Johannesburg')::date,
          valid_until=(NOW() AT TIME ZONE 'Africa/Johannesburg')::date + 7,
          customer_notes=$15, terms_and_conditions=$16, updated_at=NOW()
        WHERE id=$17 AND status='Draft' AND linked_order_id IS NULL RETURNING *`,
        [quotation.customer_name, quotation.customer_phone, quotation.customer_email,
          quotation.customer_vat_number, JSON.stringify(quotation.items), JSON.stringify(quotation.stock_components),
          quotation.subtotal, quotation.discount_type, quotation.discount_value, quotation.discount_amount,
          quotation.delivery_fee, quotation.total_amount, quotation.deposit_percentage, quotation.deposit_amount,
          quotation.customer_notes, quotation.terms_and_conditions, req.params.id]
      );
      if (!result.rows.length) return res.status(409).json({ success: false, error: 'Only unconverted draft quotations can be edited.' });
      return res.json({ success: true, quotation: result.rows[0] });
    } catch (error) { return errorResponse(res, error); }
  });

  app.patch('/admin/quotations/:id/status', requireAdminAuth, async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({success:false,error:'Invalid quotation ID.'});
    const nextStatus=String(req.body.status||'');
    const reason=String(req.body.reason||'').trim();
    const allowed={Draft:['Sent','Cancelled'],Sent:['Cancelled']};
    if(!['Sent','Cancelled'].includes(nextStatus)) return res.status(400).json({success:false,error:'Invalid quotation status.'});
    if(nextStatus==='Cancelled'&&!reason) return res.status(400).json({success:false,error:'A reason is required for this status.'});
    if(reason.length>1000) return res.status(400).json({success:false,error:'Reason is too long.'});
    let client;
    try {
      client=await pool.connect();await client.query('BEGIN');
      const current=await client.query('SELECT id,status,linked_order_id,valid_until FROM public.quotations WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!current.rowCount) {await client.query('ROLLBACK');return res.status(404).json({success:false,error:'Quotation not found.'});}
      const old=current.rows[0];
      if(old.linked_order_id || !(allowed[old.status]||[]).includes(nextStatus)) {await client.query('ROLLBACK');return res.status(409).json({success:false,error:'This status change is not permitted.'});}
      const result=await client.query('UPDATE public.quotations SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING *',[nextStatus,req.params.id]);
      await client.query('COMMIT');return res.json({success:true,quotation:result.rows[0]});
    }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});return errorResponse(res,error);}
    finally{if(client)client.release();}
  });
};
