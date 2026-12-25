const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname,'..');
const read = f => fs.readFileSync(path.join(root,f),'utf8');
const compile = source => {
 const result=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},reportDiagnostics:true});
 assert.equal(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
 return result.outputText;
};
function load(file,extra={}) {
 const m={exports:{}};
 new Function('require','module','exports',compile(read(file)))(id=>Object.hasOwn(extra,id)?extra[id]:require(id),m,m.exports);
 return m.exports;
}
const manifest=JSON.parse(read('src/site/config/legacy-public-paths.json'));
const policy=load('src/site/config/url-policy.ts',{'./legacy-public-paths.json':manifest,'astro:i18n':{getRelativeLocaleUrl:(_l,p)=>p?`/${p.replace(/^\/+|\/+$/g,'')}/`:'/'},'./locale':{DEFAULT_SITE_LOCALE:'vi',SITE_LOCALES:['vi']}});
const partPolicy=load('src/site/config/part-redirect-policy.ts',{'./part-redirects.json':JSON.parse(read('src/site/config/part-redirects.json'))});
const sitemap=load('src/site/config/sitemap-policy.ts',{'./url-policy':policy});
const urlPolicy=policy;
const seed=JSON.parse(read('seed/seed.json'));
const origin='https://vinhquangmotors.com.vn';
const bases={pages:'',posts:'/bai-viet',services:'/dich-vu',products:'/san-pham'};
execFileSync(process.execPath,[path.join(root,'scripts/build-legacy-public-paths.mjs')],{stdio:'inherit'});
let total=0;
for (const [collection,entries] of Object.entries(seed.content)) {
 for (const entry of entries) {
  if (!entry.data.legacy_url) continue;
  const old=new URL(entry.data.legacy_url).pathname;
  if(collection==='products'){assert.equal(policy.legacyPath(collection,entry.slug),undefined);assert.equal(urlPolicy.entryHref(collection,{id:entry.slug,data:{}},'vi'),`/san-pham/${entry.slug}/`);assert.equal(partPolicy.partRedirect(policy.publicLegacySlug(old,"posts")).legacyId,String(entry.data.legacy_id));continue;}
  const alias=`${bases[collection]}/${entry.slug}`;
  assert.equal(policy.legacyPath(collection,entry.slug),old);
  assert.equal(policy.canonicalPublicPath(alias),old);
  assert.equal(policy.canonicalPublicPath(old),old);
  assert.equal(policy.canonicalPublicPath(old.slice(0,-1)),old);
  assert.equal(urlPolicy.entryHref(collection,{id:entry.slug,data:{}},'vi'),old);
  assert.equal(urlPolicy.searchResultHref({collection,id:'id',slug:entry.slug},'vi'),old);
  assert.equal(policy.canonicalInternalHref(alias+'?a=1#x',origin),old+'?a=1#x');
  assert.equal(policy.canonicalInternalHref(origin+old,origin),old);
  if(collection==='posts'||collection==='services')assert.equal(policy.publicLegacySlug(old,collection),entry.slug);
  total++;
 }
}
assert.equal(total,2844);
assert.equal(policy.publicLegacySlug('/999999999/does-not-exist/','posts'),undefined);
assert.equal(policy.canonicalInternalHref('https://other.example/bai-viet/cung-triton-don-binh-minh-noi-dau-ngon-gio',origin),'https://other.example/bai-viet/cung-triton-don-binh-minh-noi-dau-ngon-gio');
assert.equal(policy.canonicalInternalHref('/assets/logo.png',origin),'/assets/logo.png');
assert.equal(policy.canonicalInternalHref('tel:0900000000',origin),'tel:0900000000');
assert.equal(urlPolicy.entryHref('posts',{id:'bai-moi',data:{}},'vi'),'/bai-viet/bai-moi/');
assert.equal(urlPolicy.entryHref('pages',{id:'trang-chu',data:{}},'vi'),'/');
const oldHost='https://old-preview.example';
const fixture=(entries,collection)=>`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${entries.map(e=>{const loc=`${oldHost}${bases[collection]}/${e.slug}`;return `<url><loc>${loc}</loc><lastmod>2025-01-25</lastmod><image:image><image:loc>https://media.example/image.jpg</image:loc></image:image><xhtml:link rel="alternate" hreflang="vi" href="${loc}" /></url>`}).join('\n')}\n</urlset>`;
let sitemapEntries=0, oldIndexable=0;
const redirectPaths=new Set(Object.values(JSON.parse(read("src/site/config/part-redirects.json"))).map(x=>x.legacyPath));
for (const [collection,entries] of Object.entries(seed.content)) {
 const published=entries.filter(e=>e.status==='published'&&!e.seo?.noIndex);
 const xml=sitemap.rewriteSitemap(fixture(published,collection),origin,redirectPaths);
 const urls=[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
 const expected=published.filter(e=>!policy.isNonIndexablePath(`${bases[collection]}/${e.slug}`)).map(e=>origin+urlPolicy.entryHref(collection,{id:e.slug,data:{}},'vi')).filter(h=>!redirectPaths.has(new URL(h).pathname));
 assert.deepEqual(urls,expected);
 assert.equal(new Set(urls).size,urls.length);
 assert.equal([...xml.matchAll(/<xhtml:link[^>]*href="([^"]+)"/g)].length,urls.length);
 assert.ok(!xml.includes(oldHost));
 if(urls.length) assert.ok(xml.includes('<image:loc>https://media.example/image.jpg</image:loc>'));
 sitemapEntries+=urls.length;
 oldIndexable+=published.filter(e=>collection!=="products"&&e.data.legacy_url&&!policy.isNonIndexablePath(`${bases[collection]}/${e.slug}`)).length;
}
assert.equal(sitemapEntries,2866); assert.equal(oldIndexable,2842);
const index=sitemap.rewriteSitemap(`<sitemapindex><sitemap><loc>${oldHost}/sitemap-posts.xml</loc></sitemap></sitemapindex>`,origin);
assert.ok(index.includes(origin+'/sitemap-posts.xml')); assert.ok(!index.includes('.xml/'));
assert.throws(()=>sitemap.rewriteSitemap('<html>error</html>',origin));
// Execute the actual post and service route frontmatter under test doubles. No Astro runtime claim.
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
function route(file,stubs){const source=read(file).match(/^---\s*\n([\s\S]*?)\n---/)[1];const js=compile(source);return async Astro=>new AsyncFunction('Astro','require','exports',js)(Astro,id=>Object.hasOwn(stubs,id)?stubs[id]:{},{});}
const identity={identity:{siteTitle:'Vinh Quang Motors'},cacheHint:{}};
let status='published', absent=false, queryError=false, seenSlug;
let partAvailable=false;
const entry=(slug)=>({id:slug,data:{id:'id',slug,status,title:'Test',updatedAt:new Date(),terms:{},related_post_slugs:[]},edit:{}});
const pageView=load('src/site/config/page-view.ts',{'./page-block-groups.json':JSON.parse(read('src/site/config/page-block-groups.json'))});
const stubs={
 '@site/config/page-view':pageView,
 emdash:{decodeSlug:s=>s,getEmDashEntry:async(_c,s)=>{seenSlug=s;const product=_c==='products'?{...entry(s),data:{...entry(s).data,legacy_id:'12510',is_demo:'false'}}:entry(s);return {entry:absent||(_c==='products'&&!partAvailable)?null:product,error:queryError?new Error('fixture'):undefined,cacheHint:{}}},getSeoMeta:(_e,o)=>({canonical:origin+o.path}),getMenuWithCacheHint:async()=>({data:{items:[]},cacheHint:{}}),getMenus:async()=>[]},
 '@site/config/seo-origin':{seoOrigin:()=>origin},'@site/config/part-redirect-policy':partPolicy,'@site/config/url-policy':urlPolicy,
 '@site/config/locale':{resolveSiteLocale:()=> 'vi',createDateFormatter:()=>()=>''},
 '@site/config/messages':{getSiteMessages:()=>({shell:{home:'Home'},posts:{title:'News'}})},
 '@components/post':{toPostCardProps:()=>({}),originalPublicationDate:()=>null},
 '@components/media':{resolveMediaUrl:()=>undefined},
 '@queries/site-identity':{loadSiteIdentity:async()=>identity},
 '@queries/listing':{loadListing:async()=>({entries:[],getTerms:()=>[],cacheHint:{}})}
};
const postRoute=route('src/pages/bai-viet/[slug].astro',stubs);
const serviceRoute=route('src/pages/dich-vu/[slug].astro',stubs);
const astro=(pathname,params)=>({url:new URL(pathname,origin),params,currentLocale:'vi',redirect:(to,status)=>new Response(null,{status,headers:{Location:to}})});
(async()=>{
 const [slug,old]=Object.entries(manifest.posts).find(([s,p])=>p.split('/')[2]!==s);
 const [,id,legacySlug]=old.split('/');
 assert.equal(await postRoute(astro(old,{legacyId:id,legacySlug})),undefined); assert.equal(seenSlug,slug);
 const alias=await postRoute(astro('/bai-viet/'+slug+'?q=1',{slug}));assert.equal(alias.status,301);assert.equal(alias.headers.get('Location'),old+'?q=1');
 const slash=await postRoute(astro(old.slice(0,-1),{legacyId:id,legacySlug}));assert.equal(slash.status,301);assert.equal(slash.headers.get('Location'),old);
 assert.equal((await postRoute(astro('/99999/not-found/',{legacyId:'99999',legacySlug:'not-found'}))).status,404);
 status='draft';assert.equal((await postRoute(astro(old,{legacyId:id,legacySlug}))).status,404);status='published';
 absent=true;assert.equal((await postRoute(astro(old,{legacyId:id,legacySlug}))).status,404);absent=false;
 assert.equal(await postRoute(astro('/bai-viet/bai-moi/',{slug:'bai-moi'})),undefined);
 partAvailable=true; const part=await postRoute(astro('/12510/xi-lanh-tong-phanh/?ref=old',{legacyId:'12510',legacySlug:'xi-lanh-tong-phanh'}));assert.equal(part.status,301);assert.equal(part.headers.get('Location'),'/san-pham/xi-lanh-tong-phanh/?ref=old');partAvailable=false;
 for(const [slug,p] of Object.entries(manifest.services)){assert.equal(await serviceRoute(astro(p,{})),undefined);assert.equal(seenSlug,slug);const r=await serviceRoute(astro('/dich-vu/'+slug+'/',{slug}));assert.equal(r.status,301);assert.equal(r.headers.get('Location'),p);}
 console.log(`PASS: ${total} exact legacy identities, ${sitemapEntries} simulated published/indexable sitemap entries (${oldIndexable} legacy), route frontmatter tests for legacy/alias/slash/draft/missing/new and service routes.`);
})().catch(e=>{console.error(e);process.exitCode=1});
