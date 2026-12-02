'use strict';
const crypto = require('node:crypto');
const TTL = 10 * 60 * 1000;
const BLOCKED = new Set(['customer@example.com','gideonfick@gmail.com','gideon@thesnackmerchant.co.za','orders@thesnackmerchant.co.za','info@thesnackmerchant.co.za','sales@thesnackmerchant.co.za']);
function emailAddress(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ? email : null;
}
function digest(key, ...parts) { return crypto.createHmac('sha256',key).update(JSON.stringify(parts)).digest('hex'); }
function equal(a,b) { return typeof a==='string' && typeof b==='string' && /^[a-f0-9]{64}$/.test(a) && /^[a-f0-9]{64}$/.test(b) && crypto.timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex')); }
function eligible(email) { return !!email && !BLOCKED.has(email) && !email.endsWith('@thesnackmerchant.co.za'); }
function summary(row) { const {order_number,order_type,total_amount,order_status,payment_status,created_at}=row; return {order_number,order_type,total_amount,order_status,payment_status,created_at}; }
function makeHistoryService({store,send,key,now=Date.now,randomCode=()=>String(crypto.randomInt(0,1000000)).padStart(6,'0')}) {
  if(typeof key!=='string'||!/^[a-f0-9]{64}$/i.test(key)) throw Error('Order history secret not configured');
  return {
    async request(value) {
      const email=emailAddress(value); if(!email) return {invalid:true};
      const id=crypto.randomBytes(24).toString('hex'), code=randomCode(), timestamp=now();
      const row={id,emailHash:digest(key,'email',email),codeHash:digest(key,'code',id,email,code),created:timestamp,expires:timestamp+TTL};
      if(!await store.issue(row)) return {limited:true};
      // Never test whether orders exist before sending; identical response for unknown addresses.
      try { await send(email,code); } catch { /* Generic response; user can retry after cooldown. */ }
      return {challenge:id};
    },
    async verify(value,id,code) {
      const email=emailAddress(value);
      if(!email||typeof id!=='string'||!/^[a-f0-9]{48}$/.test(id)||typeof code!=='string'||!/^\d{6}$/.test(code)) return null;
      const rows=await store.consume(id,digest(key,'email',email),digest(key,'code',id,email,code),now(),eligible(email)?email:null);
      return rows===null?null:rows.map(summary);
    }
  };
}
function postgresStore(pool) {
  async function transaction(fn) { const c=await pool.connect(); try {await c.query('BEGIN');const out=await fn(c);await c.query('COMMIT');return out;} catch(e){await c.query('ROLLBACK');throw e;} finally{c.release();} }
  return {
    issue(row) {return transaction(async c=>{
      // Shared across backend processes; bound global mail expenditure and per-address abuse.
      await c.query('SELECT pg_advisory_xact_lock(44000441)');
      await c.query("DELETE FROM public.customer_history_challenges WHERE created_at < CURRENT_TIMESTAMP - interval '24 hours'");
      const counts=(await c.query(`SELECT count(*) AS global_count, count(*) FILTER (WHERE email_hash=$1) AS email_count,
        count(*) FILTER (WHERE email_hash=$1 AND created_at > CURRENT_TIMESTAMP - interval '60 seconds') AS recent_count
        FROM public.customer_history_challenges WHERE created_at > CURRENT_TIMESTAMP - interval '1 hour'`,[row.emailHash])).rows[0];
      if(Number(counts.global_count)>=60||Number(counts.email_count)>=3||Number(counts.recent_count)>=1)return false;
      await c.query(`INSERT INTO public.customer_history_challenges(id,email_hash,code_hash,expires_at)
        VALUES ($1,$2,$3,CURRENT_TIMESTAMP + interval '10 minutes')`,[row.id,row.emailHash,row.codeHash]);return true;
    });},
    consume(id,emailHash,codeHash,now,email) {return transaction(async c=>{
      const row=(await c.query(`SELECT email_hash,code_hash,attempts,consumed_at,(expires_at <= CURRENT_TIMESTAMP) AS expired
        FROM public.customer_history_challenges WHERE id=$1 FOR UPDATE`,[id])).rows[0];
      if(!row||row.expired||row.consumed_at||Number(row.attempts)>=5)return null;
      await c.query('UPDATE public.customer_history_challenges SET attempts=attempts+1 WHERE id=$1',[id]);
      if(!equal(row.email_hash,emailHash)||!equal(row.code_hash,codeHash))return null;
      await c.query('UPDATE public.customer_history_challenges SET consumed_at=CURRENT_TIMESTAMP WHERE id=$1',[id]);
      if(!email)return [];
      // Only non-sensitive summary fields, never addresses, items, customer names, contact details or recovery secrets.
      return (await c.query(`SELECT order_number,order_type,total_amount,order_status,payment_status,created_at
        FROM public.orders WHERE lower(btrim(customer_email))=$1 ORDER BY created_at DESC NULLS LAST,id DESC LIMIT 100`,[email])).rows;
    });}
  };
}
// Local RAM adapter only. The service and response allowlist are identical to production.
function memoryStore(getOrders) {
 const records=new Map();return {
  async issue(row){const recent=[...records.values()].filter(r=>r.created>row.created-3600000);if(recent.length>=60||recent.filter(r=>r.emailHash===row.emailHash).length>=3||recent.some(r=>r.emailHash===row.emailHash&&r.created>row.created-60000))return false;records.set(row.id,{...row,attempts:0,consumed:false});return true;},
  async consume(id,emailHash,codeHash,now,email){const r=records.get(id);if(!r||r.expires<=now||r.consumed||r.attempts>=5)return null;r.attempts++;if(!equal(r.emailHash,emailHash)||!equal(r.codeHash,codeHash))return null;r.consumed=true;return email?getOrders().filter(o=>emailAddress(o.customer_email)===email).slice(-100).reverse():[];}
 };
}
module.exports={makeHistoryService,postgresStore,memoryStore,emailAddress,eligible};
