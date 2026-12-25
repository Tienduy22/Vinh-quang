# ADR: Vinh Quang chatbot runtime

Accepted for the supplied client project, 09 December 2026.

The approved chatbot design requires shared server functionality across public chat APIs, staff APIs and scheduled processing. `src/lib/chatbot/` owns this server-only runtime. It does not import components, layouts or routes. Route URLs are supplied by the existing site URL policy at the request/worker boundary. `http.ts` is the Astro request adapter; its URL-policy import prepares public URLs, not CMS I/O in presentation.

Site-specific widget and browser controller belong to `src/site/shell`. `Base.astro` supplies contact and booking URLs. Public routes own request lifecycle through the shared adapter. The existing EmDash scheduled handler and notification cron remain composed in `src/worker.ts`.

D1 chatbot storage is separate from CMS. A setup script adds real bindings without guessing resource IDs. The deployment gate is separate from build: `CHATBOT_ENABLED=false` until credentials, resources, migrations and acceptance tests are ready. Semantic cache and embedding classification are implemented but initially disabled pending calibration.

The existing `/staff` EmDash role check (role >= 40) also protects the staff chatbot page and APIs. Automation has a distinct bearer secret. No CMS credentials reach the browser. This reuses the site's verified staff identity rather than inventing a second login database.

Ingestion traverses the published corpus, compares timestamps/counts again before activation, and reuses content-addressed embeddings. It is incremental at indexing/embedding level, while enumeration remains a full reconciliation (MCP content_list has no updated-since filter). Snapshots use immutable vector namespaces. No source deletion is applied to the active snapshot until the replacement passes checks.
