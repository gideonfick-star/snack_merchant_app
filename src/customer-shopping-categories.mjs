// Customer shop presentation only. Existing catalogue codes, variant IDs and
// admin classifications remain authoritative for business processing.
export const SHOP_CATEGORIES = Object.freeze([
  'Peanuts','Cashews','Almonds','Macadamias','Pistachios','Pecans','Walnuts',
  'Hazelnuts','Brazil Nuts','Mixed Nuts','Dried Fruit','Diced Fruit',
  'Seeds & Health Pantry','Chocolate & Yoghurt Treats','Sweets & Candy',
  'Savoury Snacks','Honey'
]);
export const FEATURED_CATEGORIES = Object.freeze([
  'Cashews','Mixed Nuts','Dried Fruit','Almonds','Peanuts','Seeds & Health Pantry',
  'Chocolate & Yoghurt Treats','Sweets & Candy','Savoury Snacks'
]);
const chocolate = 'Chocolate & Yoghurt Treats';
const candy = 'Sweets & Candy';
const byCode = Object.freeze({
  CNL44:['Mixed Nuts'], CNL48:['Mixed Nuts'],
  CNL71:['Dried Fruit',candy], CNL72:['Dried Fruit',candy],
  CNL76:['Diced Fruit',candy], CNL77:['Dried Fruit',candy],
  CNL51:['Cashews',chocolate], CNL52:['Cashews',chocolate], CNL53:['Cashews',chocolate],
  CNL99:[chocolate], CNL100:['Peanuts',chocolate], CNL101:['Dried Fruit',chocolate],
  CNL102:['Cashews',chocolate], CNL103:[chocolate,candy], CNL104:[chocolate,candy],
  CNL105:['Macadamias',chocolate], CNL106:['Almonds',chocolate], CNL107:['Almonds',chocolate],
  CNL108:['Almonds',chocolate,candy], CNL109:['Peanuts',chocolate,candy], CNL110:[candy,chocolate],
});
export function shoppingCategories(product) {
  if (Object.hasOwn(byCode,product.code)) return [...byCode[product.code]];
  const original = ['Seeds','Health Pantry'].includes(product.category) ? 'Seeds & Health Pantry' : product.category;
  const name=String(product.name||'').toLowerCase();
  const memberships=SHOP_CATEGORIES.includes(original)?[original]:[];
  if (/chocolate|yog(?:h)?urt|milky\s*bar|cocoa|\bastros\b|speckled eggs/.test(name)) memberships.push(chocolate);
  if (/\bcandy\b|sugared fruit|pink and white|\bastros\b|speckled eggs/.test(name)) memberships.push(candy);
  return [...new Set(memberships)];
}
const preferredImages = Object.freeze({
  'Cashews':['CNL07','CNL08'], 'Mixed Nuts':['CNL22','CNL23'],
  'Dried Fruit':['CNL59','CNL60','CNL61'], 'Almonds':['CNL01'], 'Peanuts':['CNL12'],
  'Seeds & Health Pantry':['CNL93','CNL91'],
  [chocolate]:['CNL104','CNL103','CNL102','CNL51'],
  [candy]:['CNL76','CNL77','CNL103','CNL110'],
  'Savoury Snacks':['CNL117','CNL115']
});
export function categoryPhoto(products,category){
  const candidates=products.filter(p=>p.shopCategories.includes(category)&&p.image);
  for(const code of preferredImages[category]||[]){const found=candidates.find(p=>p.code===code);if(found)return found;}
  return candidates[0];
}
