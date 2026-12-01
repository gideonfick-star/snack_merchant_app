import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
const dist=path.join(root,'dist');
const repo=path.dirname(root);
const catalogue=JSON.parse(fs.readFileSync(path.join(root,'catalogue.json'),'utf8'));
const images=new Map(catalogue.products.filter(p=>p.image).map(p=>[p.image,path.join(repo,'snack_merchant_backend','uploads',decodeURIComponent(p.image.split('/').at(-1)))]));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.gif':'image/gif'};
const csp="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; worker-src 'none'";
if(!fs.existsSync(path.join(dist,'index.html'))){console.error('Build the isolated preview first.');process.exit(1);}
const server=http.createServer((req,res)=>{
 res.setHeader('Content-Security-Policy',csp);res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end('Preview is read-only');}
 if(req.headers.host!=='127.0.0.1:4179'){res.writeHead(403);return res.end('Local preview only');}
 const url=(req.url??'').split('?')[0];
 let file;
 if(url==='/')file=path.join(dist,'index.html');
 else if(url==='/preview-logo')file=path.join(repo,'public','snack-logo.png');
 else if(images.has(url))file=images.get(url);
 else if(/^\/assets\/[A-Za-z0-9_.-]+$/.test(url))file=path.join(dist,url.slice(1));
 if(!file||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end('Not available in preview');}
 const type=mime[path.extname(file).toLowerCase()];if(!type){res.writeHead(404);return res.end('Unsupported file');}
 res.setHeader('Content-Type',type);if(req.method==='HEAD')return res.end();fs.createReadStream(file).pipe(res);
});
server.listen(4179,'127.0.0.1',()=>console.log('Isolated read-only UX preview: http://127.0.0.1:4179'));
