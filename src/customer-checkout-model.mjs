export const BASKET_KEY='tsm-customer-basket-v1';
export const DELIVERY_TIERS=[{grams:5000,fee:69},{grams:10000,fee:119},{grams:15000,fee:179},{grams:20000,fee:249}];
export function gramsForSize(size){const m=String(size??'').trim().match(/^(\d+(?:\.\d+)?)\s*(kg|g)$/i);return m?Math.round(Number(m[1])*(m[2].toLowerCase()==='kg'?1000:1)):null;}
export function deliveryQuote(lines,method){let grams=0,unknown=false;for(const l of lines){const g=gramsForSize(l.size);if(g===null)unknown=true;else grams+=g*l.qty;}if(method==='Collection')return {grams,unknown,fee:0,error:''};if(unknown)return {grams,unknown,fee:null,error:'Some packs have no recorded weight. Choose collection or remove those packs for PUDO delivery.'};const tier=DELIVERY_TIERS.find(t=>grams<=t.grams);return {grams,unknown,fee:tier?.fee??null,error:tier?'':'This order exceeds the 20 kg PUDO limit. Reduce your basket or choose collection.'};}
export const BASKET_TTL=30*24*60*60*1000;
export function saveBasket(lines,updatedAt=Date.now()){return JSON.stringify({updatedAt,lines:lines.map(({id,qty,price})=>({id,qty,price}))});}
export function recoverBasket(raw,products,now=Date.now()){if(!raw)return {lines:[],message:''};try{const data=JSON.parse(raw);const legacy=Array.isArray(data);const updatedAt=legacy?now:data.updatedAt;if(!Number.isFinite(updatedAt)||updatedAt>now||now-updatedAt>=BASKET_TTL)return {lines:[],message:'Your saved basket has expired. Please select your products again.'};const saved=legacy?data:data.lines;if(!Array.isArray(saved))throw Error('Invalid basket');const variants=new Map();for(const p of products)for(const v of p.variants)variants.set(v.id,{...v,name:p.name,code:p.code,image:p.image});const lines=new Map();let changed=false;for(const item of saved){const v=variants.get(item?.id);if(!v||!Number.isInteger(item.qty)||item.qty<1||item.qty>999||!Number.isFinite(v.price)||v.price<0){changed=true;continue;}if(item.price!==v.price)changed=true;const qty=Math.min(999,(lines.get(v.id)?.qty??0)+item.qty);if(lines.has(v.id))changed=true;lines.set(v.id,{...v,qty});}return {lines:[...lines.values()],updatedAt,message:changed?'Your saved basket was checked against the current catalogue. Some selections or prices changed; please review your basket.':'Your saved basket has been restored. Please review prices and availability before checkout.'};}catch{return {lines:[],message:'The saved basket could not be read. Please select your products again.'};}}
export function validateDetails(details,lines){const errors={};if(!['Collection','Delivery'].includes(details.orderType))errors.orderType='Choose delivery or collection.';if(!lines.length)errors.basket='Your basket is empty.';if(!details.name.trim())errors.name='Enter your name.';if(!details.phone.trim())errors.phone='Enter your mobile number.';if(details.orderType==='Delivery'&&!details.address.trim())errors.address='Enter your delivery address or PUDO locker details.';const quote=deliveryQuote(lines,details.orderType);if(details.orderType==='Delivery'&&quote.error)errors.delivery=quote.error;return errors;}

export function recoverCart(raw,variants,makeLine,now=Date.now()) {
  const data=recoverBasket(raw,[{variants}],now);
  const byId=new Map(variants.map(v=>[v.id,v]));
  return {...data,lines:data.lines.map(l=>({...makeLine(byId.get(l.id)),qty:l.qty}))};
}
export function reconcileCart(lines,variants,makeLine){
  const byId=new Map(variants.map(v=>[v.id,v]));
  return lines.flatMap(l=>{const v=byId.get(l.id);return v?[{...makeLine(v),qty:l.qty}]:[];});
}

export function matchesProductQuery(product,variant,query) {
  const normalized = v=>String(v||'').toLowerCase().replace(/caramelised/g,'caramelized').replace(/yogurt/g,'yoghurt');
  let base = String(product.name||'').split(' / ')[0];
  const first=product.variants[0]?.option;
  if(variant.option && first && base.toLowerCase().endsWith(' '+first.toLowerCase())) base=base.slice(0,-first.length-1);
  const haystack=normalized([product.code,base,variant.option,variant.size].join(' '));
  return normalized(query).trim().split(/\s+/).every(word=>haystack.includes(word));
}
