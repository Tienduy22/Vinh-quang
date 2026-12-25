import { canonicalPublicPath, isNonIndexablePath } from "./url-policy";
const escapeXml = (s: string) => s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
const xmlEntities: Record<string, string> = {"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'"};
const unescapeXml = (s: string) => s.replace(/&(?:amp|lt|gt|quot|apos);/g, x => xmlEntities[x] ?? x);
function publicUrl(raw: string, origin: string, entry = false): string {
  const url = new URL(unescapeXml(raw), origin);
  const path = canonicalPublicPath(url.pathname);
  // Astro directory build + trailingSlash: ignore generates entry links with a final slash.
  return escapeXml(new URL(entry && !path.endsWith("/") ? path + "/" : path, origin).href);
}
/** Transform EmDash 1.1 sitemap XML only; retain publication/noindex selection, image and lastmod. */
export function rewriteSitemap(xml: string, origin: string, redirectedPaths: ReadonlySet<string> = new Set()): string {
  if (/<sitemapindex\b/.test(xml)) return xml.replace(/<loc>([^<]+)<\/loc>/g, (_, loc: string) => `<loc>${publicUrl(loc, origin)}</loc>`);
  if (!/<urlset\b/.test(xml)) throw new Error("Unexpected EmDash sitemap format");
  const seen = new Set<string>();
  return xml.replace(/<url>[^]*?<\/url>/g, block => {
    const loc = block.match(/<loc>([^<]+)<\/loc>/);
    if (!loc) throw new Error("Sitemap entry missing loc");
    const canonical = publicUrl(loc[1], origin, true);
    if (redirectedPaths.has(new URL(unescapeXml(canonical)).pathname) || isNonIndexablePath(new URL(unescapeXml(canonical)).pathname) || seen.has(canonical)) return "";
    seen.add(canonical);
    return block.replace(loc[0], `<loc>${canonical}</loc>`).replace(/(<xhtml:link\b[^>]*\bhref=")([^"]+)(")/g, (_, start: string, href: string, end: string) => start + publicUrl(href, origin, true) + end);
  });
}

/** Append only the dedicated legacy-brand sitemap to the existing EmDash index. */
export function appendBrandSitemap(xml: string, origin: string): string {
  if (!/<sitemapindex\b/.test(xml)) return xml;
  const loc = `<loc>${escapeXml(new URL("/sitemap-brands.xml", origin).href)}</loc>`;
  if (xml.includes(loc)) return xml;
  return xml.replace("</sitemapindex>", `  <sitemap>${loc}</sitemap>\n</sitemapindex>`);
}
