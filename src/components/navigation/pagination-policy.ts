/** Canonical public pagination: one axis per tag link, no cursor combinations. */
export const TAG_PAGE_PARAMS = ["postPage", "productPage", "servicePage"] as const;
export function readPage(url: URL, key = "page"): number {
  const raw = url.searchParams.get(key);
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : 1;
}
export function paginationHref(url: URL, key: string, page: number): string {
  const params = new URLSearchParams();
  // Preserve real archive filters, not arbitrary tracking parameters or old cursors.
  if (!(TAG_PAGE_PARAMS as readonly string[]).includes(key)) {
    for (const name of ["category", "tag", "type", "brand"]) {
      const value = url.searchParams.get(name); if (value) params.set(name, value);
    }
  }
  if (page > 1) params.set(key, String(page));
  return url.pathname + (params.size ? `?${params}` : "");
}
/** Redirect only invalid/out-of-range pagination, never silently lose a valid old state. */
export function normalizedPagination(url: URL, limits: Record<string, number>): string | undefined {
  const params = new URLSearchParams(url.search);
  for (const [key, total] of Object.entries(limits)) {
    if (!params.has(key)) continue;
    const value = Math.min(readPage(url, key), Math.max(1, total));
    params.delete(key);
    if (value > 1) params.set(key, String(value));
  }
  // Preserve incoming parameter order unless the actual values need normalization.
  const changed = Object.keys(limits).some(key => {
    const old = url.searchParams.getAll(key), next = params.getAll(key);
    return old.length !== next.length || old.some((v,i)=>v!==next[i]);
  });
  return changed ? url.pathname + (params.size ? `?${params}` : "") : undefined;
}
