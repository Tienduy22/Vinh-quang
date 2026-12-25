/**
 * Resolve an EmDash media-like value to a URL usable by presentation.
 *
 * Compatibility boundary: `/_emdash/api/media/file/` is EmDash-specific knowledge.
 * Keep this route isolated here and re-verify it whenever the EmDash Compatibility Set changes.
 * The helper stays pure: no query and no Astro dependency. When `origin` is omitted,
 * internal media references remain relative so components can render them.
 */
export function resolveMediaUrl(
	image: unknown,
	origin = "",
): string | undefined {
	if (!image || typeof image !== "object") return undefined;

	const value = image as Record<string, unknown>;

	for (const candidate of [value.url, value.src]) {
		if (typeof candidate !== "string" || !candidate.trim()) continue;
		if (/^https?:\/\//i.test(candidate)) return candidate;
		if (candidate.startsWith("/") && !candidate.startsWith("//")) return origin ? new URL(candidate, origin).href : candidate;
	}

	const meta = value.meta as Record<string, unknown> | undefined;
	const storageKey =
		(typeof meta?.storageKey === "string" ? meta.storageKey : undefined) ??
		(typeof value.id === "string" ? value.id : undefined);

	if (!storageKey) return undefined;

	const path = `/_emdash/api/media/file/${storageKey}`;
	return origin ? `${origin}${path}` : path;
}
