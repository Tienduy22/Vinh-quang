import { readFile, writeFile } from 'node:fs/promises';
const seed = JSON.parse(await readFile(new URL('../seed/seed.json', import.meta.url), 'utf8'));
const destination = new URL('../src/site/config/legacy-public-paths.json', import.meta.url);
const mapping = {};
const partRedirects = JSON.parse(await readFile(new URL("../src/site/config/part-redirects.json", import.meta.url), "utf8"));
const seen = new Set();
for (const collection of ['pages', 'posts', 'products', 'services']) {
  const paths = Object.create(null);
  for (const item of seed.content[collection] ?? []) {
    if (!item.data.legacy_url) continue;
    const url = new URL(item.data.legacy_url);
    if (!['http:', 'https:'].includes(url.protocol) || url.hostname !== 'vinhquangmotors.com.vn' || url.search || url.hash || !url.pathname.endsWith('/')) throw new Error(`Unsupported legacy URL for ${collection}/${item.slug}`);
    if (collection === 'posts' && !/^\/\d+\/[^/]+\/$/.test(url.pathname)) throw new Error(`Unsupported legacy post route: ${url.pathname}`);
    if (collection === 'services' && !['/cuu-ho-giao-thong/', '/bao-hanh-sua-chua/'].includes(url.pathname)) throw new Error(`Register the service route before adding ${url.pathname}`);
    if (collection === 'pages' && url.pathname !== `/${item.slug}/` && !(item.slug === 'search-gcse' && url.pathname === '/search_gcse/')) throw new Error(`Register the page route before adding ${url.pathname}`);
    if (collection === 'products') {
      // The original URL belongs to the historical post route, which redirects to the canonical product.
      const part = Object.values(partRedirects).find(x => x.productSlug === item.slug && x.legacyId === String(item.data.legacy_id) && x.legacyPath === url.pathname);
      if (!part || !seen.has(url.pathname)) throw new Error(`Unverified legacy product identity: ${item.slug}`);
      continue;
    }
    if (seen.has(url.pathname) || Object.hasOwn(paths,item.slug)) throw new Error(`Duplicate legacy identity: ${url.pathname}`);
    seen.add(url.pathname);
    paths[item.slug] = url.pathname;
  }
  mapping[collection] = paths;
}
const expected = JSON.stringify(mapping) + '\n';
if (process.argv.includes('--write')) await writeFile(destination, expected);
else if (await readFile(destination,'utf8') !== expected) throw new Error('Legacy SEO mapping stale; review seed and run --write');
console.log(`Verified ${seen.size} legacy paths: ${Object.entries(mapping).map(([c,m])=>`${c}=${Object.keys(m).length}`).join(', ')}`);
