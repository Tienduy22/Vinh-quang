import mapping from "./part-redirects.json";
const redirects: Record<string, {legacyId: string; productSlug: string; legacyPath: string}> = mapping;
export function partRedirect(postSlug: string) {
 return Object.hasOwn(redirects, postSlug) ? redirects[postSlug] : undefined;
}
export function partRedirectSlug(postSlug: string): string | undefined { return partRedirect(postSlug)?.productSlug; }
export function isPublishedPart(postSlug: string, data: {status?: string;legacy_id?: string;is_demo?: string}): boolean {
 const row=partRedirect(postSlug);
 return !!row && data.status === "published" && data.is_demo !== "true" && String(data.legacy_id) === row.legacyId;
}
