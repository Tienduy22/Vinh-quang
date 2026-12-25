import { env } from "cloudflare:workers";
import {
  getEmDashCollection,
  getTaxonomyTermsWithCacheHint,
  getTermsForEntries,
} from "emdash";
import { mergeCacheHints } from "../_shared/cache";

type CollectionName = Parameters<typeof getEmDashCollection>[0];
type CollectionQuery = NonNullable<Parameters<typeof getEmDashCollection>[1]>;
type TermsByEntry = Awaited<ReturnType<typeof getTermsForEntries>>;

export type ListingOptions = CollectionQuery & {
  /**
   * Taxonomies to batch-load for returned entries.
   * This enriches query results but does not resolve public URLs.
   */
  includeTerms?: readonly string[];
  page?: number;
  allTags?: readonly string[];
  /** Posts: explicit vehicle_brand wins; legacy tag is used only when the field is empty. */
  postBrand?: { name: string; tag: string };
};

const EMPTY_TERMS = new Map() as TermsByEntry;

function noTerms(_taxonomy: string, entryId: string) {
  return EMPTY_TERMS.get(entryId) ?? [];
}

/**
 * Shared Platform orchestration for collection listings.
 *
 * The collection query owns the request locale. Taxonomy enrichment must use
 * the same locale so translated terms resolve consistently with the entries.
 */
export async function loadListing<TCollection extends CollectionName>(
  collection: TCollection,
  options: ListingOptions = {},
) {
  const { includeTerms = [], page, allTags = [], postBrand, ...query } = options;
  const locale = typeof query.locale === "string" ? query.locale : undefined;

  const result = page === undefined
    ? { ...(await getEmDashCollection(collection, query)), totalPages: 1, pageNumber: 1, totalItems: 0 }
    : await loadPage(collection, query, page, allTags, postBrand);
  if (page === undefined) result.totalItems = result.entries.length;

  if (
    result.error ||
    result.entries.length === 0 ||
    includeTerms.length === 0
  ) {
    return { ...result, getTerms: noTerms };
  }

  const entryIds = result.entries.map((entry) => entry.data.id as string);

  try {
    const taxonomies = await Promise.all(
      [...new Set(includeTerms)].map(async (taxonomy) => {
        const [termsByEntry, termList] = await Promise.all([
          getTermsForEntries(
            collection,
            entryIds,
            taxonomy,
            locale ? { locale } : undefined,
          ),
          getTaxonomyTermsWithCacheHint(taxonomy, {
            includeCounts: false,
            ...(locale ? { locale } : {}),
          }),
        ]);

        return { taxonomy, termsByEntry, cacheHint: termList.cacheHint };
      }),
    );

    const termsByTaxonomy = new Map<string, TermsByEntry>(
      taxonomies.map(({ taxonomy, termsByEntry }) => [taxonomy, termsByEntry]),
    );

    return {
      ...result,
      cacheHint: mergeCacheHints(
        result.cacheHint,
        ...taxonomies.map(({ cacheHint }) => cacheHint),
      ),
      getTerms(taxonomy: string, entryId: string) {
        return termsByTaxonomy.get(taxonomy)?.get(entryId) ?? [];
      },
    };
  } catch (cause) {
    const error =
      cause instanceof Error
        ? cause
        : new Error("Failed to enrich listing taxonomy terms", { cause });

    return { ...result, error, getTerms: noTerms };
  }
}

/** Numbered listing uses D1 only for count/order keys; EmDash still hydrates the selected entries. */
async function loadPage<TCollection extends CollectionName>(
  collection: TCollection,
  query: CollectionQuery,
  requestedPage: number,
  allTags: readonly string[] = [],
  postBrand?: ListingOptions["postBrand"],
) {
  const table = ({ posts: "ec_posts", products: "ec_products", services: "ec_services", pages: "ec_pages" } as Record<string,string>)[collection];
  if (!table) throw new Error(`Unsupported listing collection: ${collection}`);
  const locale = typeof query.locale === "string" ? query.locale : "vi";
  const size = Math.max(1, Math.min(100, query.limit ?? 20));
  const target = Math.max(1, Math.min(1000000, Math.floor(requestedPage) || 1));
  const predicates = ["e.status = 'published'", "e.deleted_at IS NULL", "e.locale = ?"];
  if (collection === "posts") predicates.push("NOT EXISTS (SELECT 1 FROM ec_products p WHERE p.status = 'published' AND COALESCE(p.is_demo,'false') <> 'true' AND p.deleted_at IS NULL AND p.locale = e.locale AND p.legacy_id = e.legacy_id AND e.legacy_id IS NOT NULL AND e.legacy_id <> '')");
  const bindings: (string | number)[] = [locale];
  for (const [taxonomy, raw] of Object.entries(query.where ?? {})) {
    if (!["category", "tag", "type", "line"].includes(taxonomy)) {
      throw new Error(`Unsupported listing filter: ${taxonomy}`);
    }
    const values = (Array.isArray(raw) ? raw : [raw]).filter((x): x is string => typeof x === "string");
    if (!values.length) throw new Error(`Empty listing filter: ${taxonomy}`);
    predicates.push(`EXISTS (SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.translation_group = ct.taxonomy_id WHERE ct.collection = ? AND ct.entry_id = COALESCE(e.translation_group,e.id) AND t.name = ? AND t.locale = ? AND t.slug IN (${values.map(() => "?").join(",")}))`);
    bindings.push(collection, taxonomy, locale, ...values);
  }
  for (const tag of new Set(allTags)) {
    predicates.push("EXISTS (SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.translation_group = ct.taxonomy_id WHERE ct.collection = ? AND ct.entry_id = COALESCE(e.translation_group,e.id) AND t.name = ? AND t.locale = ? AND t.slug = ?)");
    bindings.push(collection, "tag", locale, tag);
  }
  if (postBrand) {
    if (collection !== "posts" || !postBrand.name.trim() || !postBrand.tag.trim()) throw new Error("Invalid post brand filter");
    predicates.push(`(instr(',' || lower(replace(replace(trim(COALESCE(e.vehicle_brand,'')), ' ', ''), '-', '')) || ',', ',' || lower(replace(replace(trim(?), ' ', ''), '-', '')) || ',') > 0 OR (COALESCE(trim(e.vehicle_brand),'') = '' AND EXISTS (SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.translation_group = ct.taxonomy_id WHERE ct.collection = ? AND ct.entry_id = COALESCE(e.translation_group,e.id) AND t.name = ? AND t.locale = ? AND t.slug = ?)))`);
    bindings.push(postBrand.name.trim(), collection, "tag", locale, postBrand.tag);
  }
  const where = predicates.join(" AND ");
  const direction = Object.values(query.orderBy ?? {})[0] === "asc" ? "ASC" : "DESC";
  const field = Object.keys(query.orderBy ?? {})[0] ?? "created_at";
  const sort = collection === "posts" && field === "published_at"
    ? "COALESCE(CASE WHEN length(trim(e.legacy_published_at)) IN (10,19) THEN julianday(trim(e.legacy_published_at),'-7 hours') ELSE julianday(trim(e.legacy_published_at)) END,julianday(e.published_at))"
    : ["created_at", "published_at", "display_order"].includes(field) ? `e.${field}` : null;
  if (!sort) throw new Error(`Unsupported listing order: ${field}`);
  try {
    const db = env.DB;
    const scope = await getEmDashCollection(collection, { ...query, status: "published", limit: 1 });
    if (scope.error) return { ...scope, entries: [], totalItems: 0, totalPages: 1, pageNumber: 1 };
    const countStatement = db.prepare(`SELECT COUNT(*) AS total FROM ${table} e WHERE ${where}`).bind(...bindings);
    const keyStatement = (offset: number) => db.prepare(`SELECT e.slug FROM ${table} e WHERE ${where} ORDER BY ${sort} ${direction}, e.id ${direction} LIMIT ? OFFSET ?`).bind(...bindings, size, offset);
    // First page is the dominant public archive request. Batch both read-only
    // statements in one D1 call, keeping the same predicates and sort order.
    // Other pages still need COUNT first to clamp an out-of-range request.
    let totalItems: number;
    let slugs: string[];
    let pageNumber: number;
    if (target === 1) {
      const [count, keys] = await db.batch<{total?: number; slug?: string}>([countStatement, keyStatement(0)]);
      if (!count?.success || !keys?.success) throw new Error("Listing batch query failed");
      totalItems = count.results[0]?.total ?? 0;
      pageNumber = 1;
      slugs = keys.results.map(row => row.slug).filter((slug): slug is string => typeof slug === "string");
      if (slugs.length !== keys.results.length) throw new Error("Invalid listing key");
    } else {
      const countRow = await countStatement.first<{total:number}>();
      totalItems = countRow?.total ?? 0;
      pageNumber = Math.min(target, Math.max(1, Math.ceil(totalItems / size)));
      const keys = await keyStatement((pageNumber - 1) * size).all<{slug:string}>();
      if (!keys.success) throw new Error("Listing key query failed");
      slugs = keys.results.map(row => row.slug);
    }
    const totalPages = Math.max(1, Math.ceil(totalItems / size));
    if (!slugs.length) return { ...scope, entries: [], nextCursor: undefined, totalItems, totalPages, pageNumber };
    const hydrated = await getEmDashCollection(collection, {
      ...query, status: "published", limit: Math.max(1, slugs.length),
      where: { ...(query.where ?? {}), slug: slugs },
    });
    if (hydrated.error) return { ...hydrated, cacheHint: mergeCacheHints(scope.cacheHint, hydrated.cacheHint), totalItems, totalPages, pageNumber };
    const bySlug = new Map(hydrated.entries.map(entry => [entry.id.split("/").filter(Boolean).at(-1), entry]));
    const entries = slugs.map(slug => bySlug.get(slug)).filter((entry): entry is typeof hydrated.entries[number] => !!entry);
    if (entries.length !== slugs.length) throw new Error("Listing changed during pagination; reload the archive");
    return { ...hydrated, entries, cacheHint: mergeCacheHints(scope.cacheHint, hydrated.cacheHint), nextCursor: undefined, totalItems, totalPages, pageNumber };
  } catch (cause) {
    const error = cause instanceof Error ? cause : new Error("Listing query failed", { cause });
    const failed = await getEmDashCollection(collection, { ...query, status: "published", limit: 1 });
    return { ...failed, error, entries: [], totalItems: 0, totalPages: 1, pageNumber: 1 };
  }
}

/** Shared service directory: the published CMS collection is the sole owner. */
export function loadServiceListing(locale: string, page = 1, includeTerms: readonly string[] = []) {
  return loadListing("services", { locale, status: "published", limit: 24, page,
    orderBy: { display_order: "asc" }, includeTerms });
}
