# ADR: Smart Rescue runtime isolation

Status: design approved by user, implementation candidate pending runtime acceptance.

Smart Rescue is a bounded business context in the existing Astro Worker. Server-only domain code lives under `src/lib/rescue`, following the existing client-specific server extension pattern used by chatbot. HTTP routes and the Worker scheduler are the callers. Client compositions under `src/site/compositions/rescue` only communicate through same-origin HTTP; they do not import server modules or query CMS. The dedicated D1 and private R2 bindings are optional until the operator provisions them. No change to existing CMS/chatbot schemas. The original rescue hotline anchor remains the fallback when the feature is disabled. New rescue screens use their own stylesheet and lazy map module.

Alternatives considered: adding rescue lifecycle to service-request tables (rejected: different state, GPS, payment and retention); separate Worker and authentication (rejected: complexity and duplicate identity); continuous sockets (deferred: approved 10-second adaptive polling is sufficient for initial scale). No dependency on AI. Real-time means periodic foreground GPS, not background vehicle telemetry.

Specific decisions added during implementation: accepted staff member is the GPS publisher, conservative daily map budget, private JPEG re-encoding, rectangle-based configurable service regions, explicit bootstrap admin, disabled-by-default feature flag. The map dependency is declared but the lockfile must be regenerated in the operator's environment. All runtime assumptions are subject to staging tests.
