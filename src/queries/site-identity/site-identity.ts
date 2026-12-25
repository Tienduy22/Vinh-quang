import { getSiteSettingsWithCacheHint } from "emdash";

/** Resolved media reference from getSiteSettingsWithCacheHint(). */
export interface MediaReference {
	mediaId: string;
	alt?: string;
	url?: string;
	width?: number;
	height?: number;
}

export interface SiteIdentitySettings {
	title?: string;
	tagline?: string;
	logo?: MediaReference;
	favicon?: MediaReference;
	seo?: { defaultOgImage?: MediaReference | null };
}

export interface SiteIdentity {
	siteTitle: string;
	siteTagline: string;
	siteLogo: MediaReference | null;
	defaultOgImage?: string;
}

const DEFAULT_SITE_TITLE = "My Site";
const DEFAULT_SITE_TAGLINE = "Content and updates.";

function resolveSiteIdentity(settings?: SiteIdentitySettings): SiteIdentity {
	return {
		siteTitle: settings?.title ?? DEFAULT_SITE_TITLE,
		siteTagline: settings?.tagline ?? DEFAULT_SITE_TAGLINE,
		siteLogo: settings?.logo?.mediaId && settings.logo.url ? settings.logo : null,
		defaultOgImage: settings?.seo?.defaultOgImage?.url || undefined,
	};
}

/**
 * Shared site-identity query capability.
 *
 * Owns reading site settings together with fallback normalization and returns
 * the cache hint so each caller can attach the same settings dependency to its
 * own response cache.
 */
export async function loadSiteIdentity() {
	const { data, cacheHint } = await getSiteSettingsWithCacheHint();
	// Settings owns the logo; never guess a storage key or replace it with an asset.
	if (!data?.logo?.mediaId || !data.logo.url) console.warn("[site-identity] Missing or unresolved Site Settings logo. Run node scripts/sync-site-logo.mjs after local bootstrap, or upload/select the logo in Admin > Site Settings.");

	return {
		identity: resolveSiteIdentity(data),
		cacheHint,
	};
}
