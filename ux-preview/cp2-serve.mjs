// Local, isolated integration harness. No Supabase, Render, Resend, PayFast or Stock Control clients.
import http from 'node:http';
import {verifyCustomerPrices} from '../snack_merchant_backend/customer-price-verification.mjs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const {insertCustomerOrder,recoverCustomerOrder,submissionHash}=require('../snack_merchant_backend/customer-order-recovery.js');
// RAM-only fixture: no database clients, email or payment adapters.
const rows=new Map(), interrupted=new Set(), paymentAttempts=new Map(), beforePayment=new Set();
const {decision,result}=require('../snack_merchant_backend/customer-payment-attempt.js');const {buildPaymentUrl}=require('../snack_merchant_backend/customer-payfast-gateway.js');
const dummyGateway={PAYFAST_URL:'https://sandbox.payfast.co.za/eng/process',APP_URL:'https://example.invalid',BACKEND_URL:'https://example.invalid',PAYFAST_MERCHANT_ID:'TEST_ONLY',PAYFAST_MERCHANT_KEY:'TEST_ONLY',PAYFAST_PASSPHRASE:'TEST_ONLY'};let nextId=1;
const fakePool={async query(sql,args){if(sql.startsWith('SELECT'))return {rows:rows.has(args[0])?[rows.get(args[0])]:[]};if(!sql.includes('ON CONFLICT (checkout_submission_hash) DO NOTHING'))throw Error('Unexpected fixture query');if(rows.has(args[14]))return {rows:[]};const row={id:nextId++,customer_name:args[1],customer_email:args[3],created_at:new Date().toISOString(),order_number:'TEST-RECOVERY-'+nextId,order_type:args[4],total_amount:args[8],delivery_fee:args[9],payment_method:args[10],order_status:args[12],payment_status:args[13],checkout_request_hash:args[15]};rows.set(args[14],row);return {rows:[row]};}};
const {makeHistoryService,memoryStore}=require('../snack_merchant_backend/customer-order-history.js');
const historyService=makeHistoryService({store:memoryStore(()=>[...rows.values()]),key:'a'.repeat(64),send:async(_email,code)=>console.log('LOCAL TEST verification code:',code)});
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const repo = path.dirname(root);
const dist = path.join(root, 'dist', 'cp2');
const port = 4180;
const host = `127.0.0.1:${port}`;
const snapshot = JSON.parse(fs.readFileSync(path.join(root, 'catalogue.json'), 'utf8'));
const imageMap = new Map();
const productImages = {};
for (const product of snapshot.products) {
  if (!product.image) continue;
  const name = decodeURIComponent(product.image.split('/').at(-1));
  if (name !== path.basename(name) || name === '.' || name === '..') continue;
  const url = `/fixture-image/${encodeURIComponent(name)}`;
  imageMap.set(url, path.join(repo, 'snack_merchant_backend', 'uploads', name));
  productImages[product.code] = url;
}
// Deliberately synthetic availability fixtures, not current physical stock.
const stock = { CNL08: 'Available on Order', CNL01: 'In Stock', CNL22: 'Low Stock' };
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml', '.gif':'image/gif', '.ico':'image/x-icon', '.woff':'font/woff', '.woff2':'font/woff2', '.ttf':'font/ttf', '.pdf':'application/pdf' };
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; worker-src 'none'";
if (!fs.existsSync(path.join(dist,'index.html'))) {
  console.error('Build the integration test first: npm exec --offline -- vite build --mode ux-integration --outDir ux-preview/dist/cp2');
  process.exit(1);
}
function json(res, data, status=200) {res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}
const pages = new Set(['/','/shop','/premium-nuts','/dried-fruit','/seeds-health','/chocolate-yoghurt','/honey','/gift-packs','/payment-success','/payment-cancelled']);
const server = http.createServer((req,res)=>{
  res.setHeader('Content-Security-Policy',csp);
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  if (req.headers.host !== host) return json(res,{error:'Loopback integration test only'},403);
  // Block cross-origin non-GET traffic even if another webpage tries to call the test service.
  if (req.headers.origin && req.headers.origin !== `http://${host}`) return json(res,{error:'Foreign origin blocked'},403);
  const pathname=(req.url||'').split('?')[0];
  // These endpoints do not authenticate or modify any real account. The existing startup
  // session-cleanup code requires a successful logout response to enable the local admin UI.
  if (req.method==='POST' && pathname==='/admin-auth/logout') return json(res,{authenticated:false,fixture:true});
  if (req.method==='POST' && pathname==='/admin-auth/login') {
    // A fictitious local PIN only. Never use the real production PIN here.
    let chunks=[],size=0,tooBig=false;
    req.on('data',c=>{size+=c.length;if(size>4096)tooBig=true;else chunks.push(c);});
    req.on('end',()=>{if(tooBig)return json(res,{error:'Body too large'},413);try{const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));return body.pin==='000000'?json(res,{authenticated:true,fixture:true}):json(res,{authenticated:false,fixture:true},401);}catch{return json(res,{authenticated:false},400);}});
    return;
  }
  if(req.method==='POST'&&['/orders/history/request','/orders/history/verify'].includes(pathname)){
    let chunks=[],size=0;req.on('data',c=>{size+=c.length;if(size<=4096)chunks.push(c)});
    req.on('end',async()=>{try{if(size>4096)return json(res,{error:'Body too large'},413);const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if(pathname.endsWith('/request')){const out=await historyService.request(body.email);if(out.invalid)return json(res,{error:'Enter a valid email address.'},400);if(out.limited)return json(res,{error:'Please wait before requesting another code.'},429);return json(res,{success:true,challenge:out.challenge,fixture:true});}
      const orders=await historyService.verify(body.email,body.challenge,body.code);return orders===null?json(res,{error:'Code invalid, expired or already used.'},400):json(res,{success:true,orders,fixture:true});
    }catch{return json(res,{error:'Fixture history unavailable'},400);}});return;
  }
  if(req.method==='POST'&&['/orders','/orders/recover-checkout','/orders/checkout-payment-status','/orders/fixture-payment-start'].includes(pathname)){
    let chunks=[],size=0;req.on('data',c=>{size+=c.length;if(size<=262144)chunks.push(c)});
    req.on('end',async()=>{try{
      if(size>262144)return json(res,{error:'Fixture request too large'},413);
      const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));const token=body.checkoutSubmissionToken;const hash=submissionHash(token);
      if(['/orders/checkout-payment-status','/orders/fixture-payment-start'].includes(pathname)){
        const order=rows.get(hash);if(!order)return json(res,{success:false,error:'No saved fixture order'},404);
        let attempt=paymentAttempts.get(hash);let allocated=false;
        if(pathname==='/orders/fixture-payment-start'&&decision(order,attempt)==='READY'){
          if(order.customer_name==='PAYFAST BEFORE START TEST'&&!beforePayment.has(hash)){beforePayment.add(hash);return json(res,{success:false,error:'Simulated interruption before allocation'},503);}
          // Exercise the real signing helper with fictitious configuration; never return a gateway URL.
          const signed=new URL(buildPaymentUrl(order,dummyGateway));
          if(signed.searchParams.get('m_payment_id')!==order.order_number)throw Error('Fixture payment reference mismatch');
          attempt={amount_cents:Math.round(Number(order.total_amount)*100)};paymentAttempts.set(hash,attempt);allocated=true;
        }
        return json(res,{success:true,status:{...result(order,attempt),allocated},fixture:true});
      }
      if(pathname==='/orders/recover-checkout'){const order=await recoverCustomerOrder(fakePool,token);return order?json(res,{success:true,order,fixture:true}):json(res,{success:false,error:'No saved fixture order'},404);}
      if(!Array.isArray(body.items)||!body.items.length||!Number.isFinite(Number(body.totalAmount)))return json(res,{error:'Invalid fixture order'},400);
      const failBefore=body.customerName==='BEFORE SAVE TEST',failAfter=body.customerName==='RECOVERY TEST';
      if(failBefore&&!interrupted.has(hash)){interrupted.add(hash);return json(res,{error:'Simulated interruption before saving'},503);}
      const outcome=await insertCustomerOrder(fakePool,body,token,payload=>verifyCustomerPrices(payload,{}));
      if(failAfter&&!interrupted.has(hash)){interrupted.add(hash);return json(res,{error:'Simulated response lost after saving'},503);}
      return json(res,{success:true,order:outcome.order,recovered:!outcome.created,fixture:true});
    }catch(err){return json(res,{success:false,error:err.status?err.message:'Fixture recovery failed'},err.status||400);}});return;
  }
  if (!['GET','HEAD'].includes(req.method)) return json(res,{error:'Read-only integration test: all order, payment, stock and other writes are blocked'},405);
  if (pathname==='/product-images') return json(res,productImages);
  if (pathname==='/product-pricing') return json(res,{}); // Existing production source fallback prices, not live pricing.
  if (pathname==='/product-stock') return json(res,stock);
  if (pathname==='/customer-stock-availability') return json(res,{success:true,items:[]});
  if (pathname==='/orders') return json(res,[]); // No actual customer data.
  let file;
  if (pages.has(pathname)) file=path.join(dist,'index.html');
  else if(imageMap.has(pathname)) file=imageMap.get(pathname);
  else {
    let decoded;
    try {decoded=decodeURIComponent(pathname);}catch{return json(res,{error:'Bad URL'},400);}
    if(decoded.includes('\\')||decoded.includes('\0')||decoded.split('/').includes('..'))return json(res,{error:'Invalid path'},400);
    const candidate=path.resolve(dist,'.'+decoded);
    if(candidate.startsWith(dist+path.sep))file=candidate;
  }
  if(!file||!mime[path.extname(file).toLowerCase()]||!fs.existsSync(file)||!fs.statSync(file).isFile())return json(res,{error:'Not available in integration test'},404);
  res.setHeader('Content-Type',mime[path.extname(file).toLowerCase()]);
  if(req.method==='HEAD')return res.end();
  const stream=fs.createReadStream(file);stream.on('error',()=>res.destroy());stream.pipe(res);
});
server.listen(port,'127.0.0.1',()=>console.log(`CP 2 isolated Customer App integration: http://${host} (RAM-only checkout recovery fixtures; all real writes blocked)`));
