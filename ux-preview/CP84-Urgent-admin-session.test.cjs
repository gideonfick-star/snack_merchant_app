const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const source=fs.readFileSync('snack_merchant_backend/admin-auth.js','utf8');
const ui=fs.readFileSync('src/App.jsx','utf8');
const editor=fs.readFileSync('src/CustomerOrderAmendment.jsx','utf8');
function fixture(){
 let now=1700000000000;const pin='12345678',salt='12'.repeat(16),secret='ab'.repeat(32),routes={};
 const router={post:(p,f)=>routes['POST '+p]=f,get:(p,f)=>routes['GET '+p]=f};
 const context={require:n=>n==='express'?{Router:()=>router}:crypto,module:{exports:{}},Buffer,Date:{now:()=>now},process:{env:{NODE_ENV:'production',ADMIN_PIN_HASH:salt+':'+crypto.scryptSync(pin,Buffer.from(salt,'hex'),64).toString('hex'),ADMIN_SESSION_SECRET:secret,APP_URL:'https://example.test'}}};
 vm.runInNewContext(source,context);
 function call(handler,{token,origin='https://example.test',body={}}={}){const result={status:200}; const req={ip:'test',body,cookies:{tsm_admin_session:token},get:k=>k==='origin'?origin:undefined}; const res={set(){return this},status(n){result.status=n;return this},json(d){result.data=d;return this},cookie(name,value,opts){result.cookie={name,value,opts};return this},clearCookie(name,opts){result.cleared={name,opts};return this}};handler(req,res,()=>{result.authorised=true});return result;}
 return {login:()=>call(routes['POST /login'],{body:{pin}}),session:token=>call(routes['GET /session'],{token}),protected:(token,origin)=>call(context.module.exports.requireAdminAuth,{token,origin}),logout:token=>call(routes['POST /logout'],{token}),advance:ms=>now+=ms,call,routes};
}
test('authenticated admin can work beyond 15 minutes and throughout a normal shift',()=>{const f=fixture(),r=f.login();assert.equal(r.data.authenticated,true);assert.equal(r.cookie.opts.maxAge,43200000);assert.equal(r.cookie.opts.httpOnly,true);assert.equal(r.cookie.opts.secure,true);f.advance(16*60000);assert.equal(f.protected(r.cookie.value).authorised,true);f.advance(9*3600000);assert.equal(f.session(r.cookie.value).data.authenticated,true);});
test('invalid or expired signed session is still rejected',()=>{const f=fixture(),r=f.login();assert.equal(f.protected(undefined).status,401);assert.equal(f.protected(r.cookie.value+'x').status,401);f.advance(43200000);assert.equal(f.session(r.cookie.value).data.authenticated,false);assert.equal(f.protected(r.cookie.value).status,401);});
test('origin guard, logout cookie clearing and PIN validation remain active',()=>{const f=fixture(),r=f.login();assert.equal(f.protected(r.cookie.value,'https://evil.example').status,403);assert.equal(f.logout(r.cookie.value).cleared.name,'tsm_admin_session');assert.equal(f.call(f.routes['POST /login'],{body:{pin:'00000000'}}).status,401);});
test('Admin UI detects rejected sessions without automatically retrying writes',()=>{assert.match(ui,/axios\.interceptors\.response\.use/);assert.match(ui,/error\.response\?\.status === 401/);assert.match(ui,/endExpiredSession/);assert.match(ui,/setIsAdmin\(false\);[\s\S]*?setShowAdminPinModal\(true\)/);assert.match(ui,/axios\.interceptors\.response\.eject/);assert.match(ui,/setInterval\(checkSession, 60000\)/);assert.match(ui,/return Promise\.reject\(error\)/);});
test('paid orders cannot open editor; amendment history remains visible',()=>{assert.ok(editor.includes("order.payment_status==='Unpaid'&&<button"));assert.match(editor,/Number\(order.revision_number\)>0/);});
test('manual-review and supplier fulfilment are not presented as complete stock sync',()=>{assert.match(ui,/stockSync\?\.status === "MANUAL_REVIEW"/);assert.match(ui,/Paid — Stock Review Required/);assert.match(ui,/stockSync\?\.status === "SUPPLIER_FULFILMENT"/);});
