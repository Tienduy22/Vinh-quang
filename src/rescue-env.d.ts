// Rescue shares the existing Env.DB; only private media and settings are optional.
interface RescueBindings {
  RESCUE_MEDIA?: R2Bucket;
  RESCUE_ENABLED?: string;
  RESCUE_SECRET?: string;
  RESCUE_BOOTSTRAP_ADMIN_ID?: string;
  RESCUE_HOTLINE?: string;
  RESCUE_GEOAPIFY_KEY?: string;
  RESCUE_MAP_DAILY_LIMIT?: string;
  RESCUE_TURNSTILE_SITE_KEY?: string;
  RESCUE_TURNSTILE_SECRET?: string;
  RESCUE_VAPID_PUBLIC_KEY?: string;
  RESCUE_VAPID_PRIVATE_JWK?: string;
  RESCUE_VAPID_SUBJECT?: string;
}
interface Env extends RescueBindings {}
declare namespace Cloudflare { interface Env extends RescueBindings {} }
