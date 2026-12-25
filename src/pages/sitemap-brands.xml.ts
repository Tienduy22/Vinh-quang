import type { APIRoute } from "astro";
import { getTaxonomyTermsWithCacheHint } from "emdash";
import { brandTaxonomySlug, legacyBrandHref, legacyBrandSlugs } from "@site/config/url-policy";
import { seoOrigin } from "@site/config/seo-origin";

// EmDash 1.1's sitemap index covers collections, not taxonomy archives.
// Include only verified legacy brand paths whose terms still exist in the CMS.
export const GET: APIRoute = async ({ url }) => {
  try {
    const { data } = await getTaxonomyTermsWithCacheHint("tag", { locale: "vi", includeCounts: false });
    const terms = new Set(data.map(term => term.slug));
    const entries = legacyBrandSlugs.flatMap(brand => {
      if (!terms.has(brandTaxonomySlug(brand))) return [];
      const href = legacyBrandHref(brand)!;
      return [`  <url><loc>${new URL(href, seoOrigin(url)).href}</loc></url>`];
    });
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>`, {
      headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" },
    });
  } catch (error) {
    console.error("[vq-seo] Brand sitemap unavailable", error);
    return new Response("<!-- Brand sitemap unavailable -->", { status: 503, headers: { "Content-Type": "application/xml", "Cache-Control": "no-store" } });
  }
};
