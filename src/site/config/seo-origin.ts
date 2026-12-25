import { env } from "cloudflare:workers";

/** Production has an explicit canonical origin. Local and staging must not leak production URLs. */
export function seoOrigin(url: URL): string {
  if (import.meta.env.DEV) return url.origin;
  const configured = (env as unknown as { VQ_CANONICAL_ORIGIN?: string }).VQ_CANONICAL_ORIGIN?.trim();
  if (!configured) return url.origin;
  const parsed = new URL(configured);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("VQ_CANONICAL_ORIGIN must be an HTTPS origin without path or credentials");
  }
  return parsed.origin;
}
