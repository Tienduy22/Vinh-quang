import { env } from "cloudflare:workers";

/** Read the same runtime configuration in the public form and its API. */
export function requestSecurity() {
  const config = env as unknown as {
    VQ_TURNSTILE_SITE_KEY?: string;
    VQ_TURNSTILE_SECRET_KEY?: string;
    VQ_TURNSTILE_REQUIRED?: string;
  };
  const siteKey = config.VQ_TURNSTILE_SITE_KEY?.trim() || import.meta.env.PUBLIC_VQ_TURNSTILE_SITE_KEY?.trim() || "";
  const secret = config.VQ_TURNSTILE_SECRET_KEY?.trim() || "";
  const enabled = Boolean(siteKey && secret);
  return { siteKey, secret, enabled, valid: (Boolean(siteKey) === Boolean(secret)) && (config.VQ_TURNSTILE_REQUIRED !== "true" || enabled) };
}
