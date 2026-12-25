import manifest from "./legacy-public-paths.json";
import { getRelativeLocaleUrl } from "astro:i18n";
import { DEFAULT_SITE_LOCALE, SITE_LOCALES, type SiteLocale } from "./locale";

/**
 * URL policy của website — nơi duy nhất ánh xạ entry và term thành public URL.
 *
 * Module không query dữ liệu. Caller truyền locale đã resolve từ request; mọi
 * public href sau đó đi qua cùng một policy để default locale không có prefix
 * và non-default locale dùng prefix do Astro i18n cấu hình.
 */

export type RoutableCollection = "posts" | "pages" | "products" | "services";
export type RoutableTaxonomy = "category" | "tag" | "type" | "line";
export type ListableCollection = "posts" | "products" | "services";

const COLLECTION_BASE: Record<RoutableCollection, string> = {
  posts: "/bai-viet",
  pages: "",
  products: "/san-pham",
  services: "/dich-vu",
};

const COLLECTION_INDEX: Record<ListableCollection, string> = {
  posts: "/tin-tuc",
  products: "/san-pham",
  services: "/dich-vu",
};

const TAXONOMY_BASE: Record<RoutableTaxonomy, string> = {
  category: "/category",
  tag: "/tag",
  type: "/type",
  line: "/line",
};

const STRUCTURAL_PUBLIC_PATHS = new Set([
  "/",
  "/tin-tuc",
  "/san-pham",
  "/dich-vu",
  "/hoi-dap",
  "/search-gcse",
  "/search_gcse",
]);

export function isStructuralPublicPath(path: string): boolean {
  return STRUCTURAL_PUBLIC_PATHS.has(path);
}

export interface RoutableEntry {
  id: string;
  data: { slug?: string | null };
}

export interface RoutableTerm {
  slug: string;
  label: string;
}

export interface TermLink {
  label: string;
  href: string;
}

export function isRoutableCollection(
  value: string,
): value is RoutableCollection {
  return Object.prototype.hasOwnProperty.call(COLLECTION_BASE, value);
}

/**
 * Lấy slug public từ URL-facing `entry.id`.
 *
 * EmDash hiện trả `entry.id` như route identifier. Một số loader/version có
 * thể kèm locale segment (ví dụ `en/my-post`), nên chỉ lấy segment cuối thay
 * vì dựa vào `entry.data.slug`.
 */
export function entrySlug(entry: RoutableEntry): string {
  return entry.id.split("/").filter(Boolean).at(-1) || entry.id;
}

/** Localize một pathname nội bộ bằng chính Astro i18n config. */
export function localizePath(
  path: string,
  locale: SiteLocale = DEFAULT_SITE_LOCALE,
): string {
  const normalizedPath = path.replace(/^\/+/, "");
  return getRelativeLocaleUrl(locale, normalizedPath);
}

export function homeHref(locale: SiteLocale = DEFAULT_SITE_LOCALE): string {
  return getRelativeLocaleUrl(locale, "");
}

export function entryHref(
  collection: RoutableCollection,
  entry: RoutableEntry,
  locale: SiteLocale = DEFAULT_SITE_LOCALE,
): string {
  if (collection === "pages" && entrySlug(entry) === "trang-chu") return homeHref(locale);
  const migrated = locale === DEFAULT_SITE_LOCALE ? legacyPath(collection, entrySlug(entry)) : undefined;
  if (migrated) return migrated;
  return localizePath(
    `${COLLECTION_BASE[collection]}/${encodeURIComponent(entrySlug(entry))}`,
    locale,
  );
}

/** Build a public URL for a known translated slug without fabricating an entry. */
export function translationHref(
  collection: RoutableCollection,
  slug: string,
  locale: SiteLocale = DEFAULT_SITE_LOCALE,
): string {
  if (collection === "pages" && slug === "trang-chu") return homeHref(locale);
  const migrated = locale === DEFAULT_SITE_LOCALE ? legacyPath(collection, slug) : undefined;
  if (migrated) return migrated;
  return localizePath(
    `${COLLECTION_BASE[collection]}/${encodeURIComponent(slug)}`,
    locale,
  );
}

export function collectionIndexHref(
  collection: ListableCollection,
  locale: SiteLocale = DEFAULT_SITE_LOCALE,
): string {
  return localizePath(COLLECTION_INDEX[collection], locale);
}

export function termHref(
  taxonomy: RoutableTaxonomy,
  term: Pick<RoutableTerm, "slug">,
  locale: SiteLocale = DEFAULT_SITE_LOCALE,
): string {
  const legacy = taxonomy === "tag" && locale === DEFAULT_SITE_LOCALE ? legacyBrandHref(term.slug) : undefined;
  if (legacy) return legacy;
  return localizePath(
    `${TAXONOMY_BASE[taxonomy]}/${encodeURIComponent(term.slug)}`,
    locale,
  );
}

export function toTermLinks(
  taxonomy: RoutableTaxonomy,
  terms: readonly RoutableTerm[],
  locale: SiteLocale = DEFAULT_SITE_LOCALE,
): TermLink[] {
  return terms.map((term) => ({
    label: term.label,
    href: termHref(taxonomy, term, locale),
  }));
}

/**
 * Localize URL nội bộ do CMS/menu/widget trả về.
 * External URL, hash/query-only URL, EmDash internal routes và URL đã có locale
 * prefix được giữ nguyên.
 */
export function localizePublicHref(
  href: string,
  locale: SiteLocale = DEFAULT_SITE_LOCALE,
): string {
  if (locale === DEFAULT_SITE_LOCALE) {
    const mapped = canonicalInternalHref(href);
    if (mapped !== href) return mapped;
  }
  if (!href || href.startsWith("#") || href.startsWith("?")) return href;
  if (/^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith("//")) return href;
  if (!href.startsWith("/") || href.startsWith("/_emdash/")) return href;

  const match = href.match(/^([^?#]*)([?#].*)?$/);
  const pathname = match?.[1] || href;
  const suffix = match?.[2] || "";
  const firstSegment = pathname.split("/").filter(Boolean)[0];

  // Custom/editor links may intentionally point to another locale.
  if (
    firstSegment &&
    (SITE_LOCALES as readonly string[]).includes(firstSegment)
  ) {
    return href;
  }

  return `${localizePath(pathname, locale)}${suffix}`;
}

/** Href cho kết quả search. Search trả slug riêng; không giả lập ContentEntry. */
export function searchResultHref(
  result: {
    collection?: string | null;
    slug?: string | null;
    id: string;
  },
  locale: SiteLocale = DEFAULT_SITE_LOCALE,
): string | null {
  if (
    !result.collection ||
    !isRoutableCollection(result.collection) ||
    !result.slug
  ) {
    return null;
  }

  return translationHref(result.collection, result.slug, locale);
}

/** Route map cho EmDash LiveSearch theo locale của request. */
export function liveSearchRouteMapFor(
  locale: SiteLocale = DEFAULT_SITE_LOCALE,
): Record<RoutableCollection, string> {
  return {
    posts: localizePath(`${COLLECTION_BASE.posts}/:slug`, locale),
    pages: localizePath(`${COLLECTION_BASE.pages}/:slug`, locale),
    products: localizePath(`${COLLECTION_BASE.products}/:slug`, locale),
    services: localizePath(`${COLLECTION_BASE.services}/:slug`, locale),
  };
}

/** URL tuyệt đối cho RSS/canonical khi caller có origin/site URL. */
export function absoluteUrl(path: string, siteUrl: string | URL): string {
  return new URL(path, siteUrl).toString();
}

export const searchPath = "/search_gcse/";

// Legacy URL compatibility remains part of the same public URL policy.
export type LegacyCollection = keyof typeof manifest;
const maps: Record<LegacyCollection, Record<string, string>> = manifest;
const indexExcluded = new Set(["/search_gcse/", "/da-gui-cau-hoi-thanh-cong/"]);
const oldPosts = new Map(Object.entries(maps.posts).map(([slug, path]) => [safeDecode(path).replace(/\/$/, ""), slug]));
const oldServices = new Map(Object.entries(maps.services).map(([slug, path]) => [safeDecode(path).replace(/\/$/, ""), slug]));
const oldPages = new Set(Object.values(maps.pages));
const normalize = (p: string) => p === "/" ? p : p.replace(/\/+$/, "");
function safeDecode(s: string) { try { return decodeURIComponent(s); } catch { return s; } }
export function legacyPath(collection: LegacyCollection, slug: string): string | undefined {
  const map = maps[collection];
  return Object.hasOwn(map, slug) ? map[slug] : undefined;
}
export function publicLegacySlug(path: string, collection: "posts" | "services"): string | undefined {
  return (collection === "posts" ? oldPosts : oldServices).get(normalize(safeDecode(path)));
}
// Verified from the 10 partner links in the legacy WordPress footer (04/12/2026).
export const legacyBrandSlugs = ["toyota", "honda", "mazda", "isuzu", "mitsubishi", "nissan", "suzuki", "hyundai", "kia", "ford"] as const;
const legacyBrands = new Set<string>(legacyBrandSlugs);
function brandSlug(value: string): string | undefined {
  const slug = value.trim().toLowerCase().replace(/^xe-o-to-/, "");
  return legacyBrands.has(slug) ? slug : undefined;
}
export function legacyBrandHref(value: string): string | undefined {
  const slug = brandSlug(value);
  return slug ? `${TAXONOMY_BASE.tag}/${slug}/` : undefined;
}
/** Resolve the legacy public tag slug to the existing CMS taxonomy term. */
export function brandTaxonomySlug(value: string): string {
  const slug = brandSlug(value);
  return slug ? `xe-o-to-${slug}` : value;
}
/** Convert old brand shortcuts; preserve explicitly narrowed QA filters. */
export function brandShortcut(url: URL): string | undefined {
  const pathname = normalize(url.pathname);
  if (pathname !== "/hang-xe" && pathname !== "/hoi-dap") return undefined;
  const brand = url.searchParams.get("brand");
  if (!brand || url.searchParams.has("tag") || url.searchParams.has("category")) return undefined;
  const href = legacyBrandHref(brand);
  if (!href) return undefined;
  const query = new URLSearchParams(url.searchParams);
  query.delete("brand");
  const page = query.get("page");
  if (page !== null) { query.delete("page"); if (!query.has("postPage")) query.set("postPage", page); }
  const search = query.toString();
  return href + (search ? `?${search}` : "") + url.hash;
}
/** Map only known migrated identities; unknown routes and external links are not guessed. */
export function canonicalPublicPath(path: string): string {
  const clean = normalize(safeDecode(path));
  const tagMatch = clean.match(/^\/tag\/([^/]+)$/);
  const brand = tagMatch && legacyBrandHref(tagMatch[1]);
  if (brand) return brand;
  if (clean === "/trang-chu") return "/";
  if (clean === "/search-gcse" || clean === "/search_gcse") return "/search_gcse/";
  const post = publicLegacySlug(clean, "posts");
  if (post) return maps.posts[post];
  const service = publicLegacySlug(clean, "services");
  if (service) return maps.services[service];
  for (const collection of ["posts", "services", "pages", "products"] as const) {
    const prefix = COLLECTION_BASE[collection] + "/";
    if (!clean.startsWith(prefix)) continue;
    const slug = clean.slice(prefix.length);
    if (!slug || slug.includes("/")) continue;
    const old = legacyPath(collection, slug);
    if (old) return old;
  }
  for (const old of oldPages) if (normalize(old) === clean) return old;
  return path;
}
export function isNonIndexablePath(path: string): boolean {
  return indexExcluded.has(normalize(canonicalPublicPath(path)) + "/");
}
/** Only rewrite same-site links. Keep query and fragment, and never rewrite external assets/hosts. */
export function canonicalInternalHref(href: string, origin?: string): string {
  if (!href || href.startsWith("#") || href.startsWith("?")) return href;
  const relative = href.startsWith("/") && !href.startsWith("//");
  let url: URL;
  try { url = new URL(href, origin || "https://vinhquangmotors.com.vn"); } catch { return href; }
  if (!relative && !/^https?:\/\//i.test(href) && !href.startsWith("//")) return href;
  const known = new Set(["vinhquangmotors.com.vn", "www.vinhquangmotors.com.vn", "vinhquang-motors.tienduy.workers.dev"]);
  if (!relative && url.origin !== origin && !known.has(url.hostname)) return href;
  const shortcut = brandShortcut(url);
  if (shortcut) return shortcut;
  // The former new-car catalogue was not migrated. Keep model references useful
  // by opening the site's article search, without inventing product/model pages.
  const modelPath = normalize(safeDecode(url.pathname)).toLowerCase();
  // Old test-drive sales form was not migrated; direct inquiries to the contact page.
  if (modelPath === "/dang-ky-lai-thu-xe-mitsubishi") return "/lien-he/" + url.search + url.hash;
  const modelSlug = modelPath.startsWith("/bang-gia-xe-mitsubishi/")
    ? modelPath.slice("/bang-gia-xe-mitsubishi/".length)
        .replace(/^bang-gia-xe-/, "").replace(/-va-thong-so-ky-thuat$/, "")
    : ["/mirage", "/attrage"].includes(modelPath) ? modelPath.slice(1) : "";
  const models: Record<string, string> = {
    mirage: "Mirage", attrage: "Attrage", triton: "Triton", "new-triton": "Triton",
    outlander: "Outlander", "outlander-sport": "Outlander Sport", pajero: "Pajero",
    "pajero-sport": "Pajero Sport", "all-new-pajero-sport": "Pajero Sport",
    xpander: "Xpander", "all-new-xpander": "Xpander",
  };
  if (Object.hasOwn(models, modelSlug)) {
    return `/search_gcse/?${new URLSearchParams({ collection: "posts", q: models[modelSlug] })}`;
  }
  const mapped = canonicalPublicPath(url.pathname);
  const publicRoute = /^\/(?:bai-viet|san-pham|dich-vu|category|tag|type|line)\/[^/]+\/?$/.test(url.pathname) || ["/tin-tuc", "/san-pham", "/dich-vu", "/hoi-dap", "/hang-xe", "/bao-hanh", "/search_gcse", "/search-gcse"].includes(normalize(url.pathname));
  if (!relative && mapped !== "/" && mapped !== "/search_gcse/" && mapped === url.pathname && !legacyPath("pages", normalize(url.pathname).slice(1)) && !publicLegacySlug(url.pathname, "posts") && !publicLegacySlug(url.pathname, "services") && !publicRoute) return href;
  return mapped + url.search + url.hash;
}
