// Local, isolated integration harness. No Supabase, Render, Resend, PayFast or Stock Control clients.
import http from 'node:http';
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
const pages = new Set(['/','/shop','/premium-nuts','/dried-fruit','/seeds-health','/chocolate-yoghurt','/honey','/gift-packs']);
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
server.listen(port,'127.0.0.1',()=>console.log(`CP 2 isolated Customer App integration: http://${host} (fixture data; writes blocked)`));
