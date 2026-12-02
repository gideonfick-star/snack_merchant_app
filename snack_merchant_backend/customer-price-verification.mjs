import {catalog, supplierWholesalePrices, CUSTOMER_PRODUCT_OPTIONS, calculateSellingPrice, deliveryQuote} from './customer-catalogue.mjs';
const products=new Map(catalog.map(p=>[p.code,p]));
function reject(message='Prices or product selections have changed. Refresh the shop and review your basket.') { throw Object.assign(new Error(message),{status:409}); }
function cents(n){if(typeof n!=='number' || !Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n*100))||Math.abs(n*100-Math.round(n*100))>1e-6)reject();return Math.round(n*100);}
export function verifyCustomerPrices(payload,pricing){
 if(!Array.isArray(payload.items)||!payload.items.length||!['Collection','Delivery'].includes(payload.orderType))reject();
 let subtotal=0;const seen=new Set();
 const items=payload.items.map(line=>{
  const product=products.get(line?.code), variant=product?.variants.find(v=>v.size===line.size), config=CUSTOMER_PRODUCT_OPTIONS[line?.code];
  const option=line?.option??null;
  if(!variant||!(config?config.options.includes(option):option===null)||!Number.isSafeInteger(line.qty)||line.qty<1||line.qty>999)reject();
  const id=`${product.code}${option?'-'+option.toLowerCase().replace(/[^a-z0-9]+/g,'-'):''}-${variant.size}`;
  if(line.id!==id||seen.has(id))reject();seen.add(id);
  const key=`${product.code}-${variant.size}`;
  const cost=Number(pricing[key]??supplierWholesalePrices[key]??Number(variant.price||0));
  const price=calculateSellingPrice(cost);
  if(!Number.isFinite(cost)||cost<=0||cents(line.price)!==cents(price))reject();
  const name=option?`${product.name.split(' / ')[0].replace(new RegExp(`\\s+${config.options[0]}$`,'i'),'')} — ${option}`:product.name;
  if(line.name!==name)reject();
  subtotal+=cents(price)*line.qty;
  if(!Number.isSafeInteger(subtotal))reject();
  return {id,code:product.code,name,category:product.category,desc:product.desc,size:variant.size,option,optionLabel:config?.label??null,wholesalePrice:cost,price,qty:line.qty};
 });
 const quote=deliveryQuote(items,payload.orderType);
 if(quote.fee===null||cents(payload.deliveryFee)!==cents(quote.fee)||cents(payload.totalAmount)!==subtotal+cents(quote.fee))reject('Delivery or order total has changed. Review your basket before ordering.');
 return {...payload,items,totalAmount:(subtotal+cents(quote.fee))/100,deliveryFee:quote.fee};
}
export async function verifyWithDatabase(pool,payload){
 const {rows}=await pool.query('SELECT pricing_key, wholesale_price FROM public.product_pricing');
 const pricing=Object.fromEntries(rows.map(r=>[r.pricing_key,Number(r.wholesale_price)]));
 return verifyCustomerPrices(payload,pricing);
}
