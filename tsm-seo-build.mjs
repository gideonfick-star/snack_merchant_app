import { SEO_BASE, SEO_PAGES } from './src/tsm-seo-pages.mjs';
const escapeHtml = s => s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function replaceOne(html,re,replacement){const matches=[...html.matchAll(new RegExp(re.source,re.flags.replace('g','')+'g'))];if(matches.length!==1)throw Error(`SEO build: expected one ${re}, got ${matches.length}`);return html.replace(re,()=>replacement);}
export function renderSeoHtml(html,route){const page=SEO_PAGES[route];if(!page)throw Error('Unknown SEO route '+route);const title=escapeHtml(page.title),desc=escapeHtml(page.description),url=SEO_BASE+route;
 html=replaceOne(html,/<title>[^<]*<\/title>/,`<title>${title}</title>`);
 html=replaceOne(html,/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?\s*>/,`<link rel="canonical" href="${url}" />`);
 for(const [key,attr,value] of [['description','name',desc],['og:url','property',url],['og:title','property',title],['og:description','property',desc],['twitter:title','name',title],['twitter:description','name',desc]]){
  html=replaceOne(html,new RegExp(`<meta\\s+${attr}="${key}"\\s+content="[^"]*"\\s*\\/?\\s*>`),`<meta ${attr}="${key}" content="${value}" />`);
 }
 return html;
}
export function tsmSeoBuild(){return {name:'tsm-seo-pages',apply:'build',enforce:'post',generateBundle:{order:'post',handler(_options,bundle){const entry=bundle['index.html'];if(!entry||entry.type!=='asset')throw Error('SEO build: index.html asset not available');const original=typeof entry.source==='string'?entry.source:new TextDecoder().decode(entry.source);entry.source=renderSeoHtml(original,'/');for(const route of Object.keys(SEO_PAGES).filter(r=>r!=='/'))this.emitFile({type:'asset',fileName:`seo-pages${route}.html`,source:renderSeoHtml(original,route)});}}};}
