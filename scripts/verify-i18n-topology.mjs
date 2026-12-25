import fs from "node:fs";
import path from "node:path";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  createVerificationReport,
  parseVerifierArgs,
} from "./verification-report.mjs";

const cli = parseVerifierArgs();
const defaultRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = cli.root ? resolve(cli.root) : defaultRoot;

const report = createVerificationReport({
  verifier: "platform-i18n-topology",
  repoRoot: root,
  json: cli.json,
});

const astroConfig = fs.readFileSync(path.join(root, "astro.config.mjs"), "utf8");
const localeBlock = astroConfig.match(/const siteI18n\s*=\s*\{([\s\S]*?)\};/);
const defaultLocale = localeBlock?.[1].match(/defaultLocale:\s*["']([^"']+)["']/)?.[1];
const localeList = localeBlock?.[1].match(/locales:\s*\[([^\]]*)\]/)?.[1];
const locales = [...(localeList?.matchAll(/["']([^"']+)["']/g) ?? [])].map(match => match[1]);
if (!defaultLocale || !locales.includes(defaultLocale)) {
  report.error("I18N-TOPOLOGY-003", "Astro locale configuration is missing or inconsistent", { file: "astro.config.mjs" });
}
const routeRegistry = astroConfig.match(/const localizedPublicRouteRegistry\s*=\s*\[([\s\S]*?)\];/);
const requiredPublicRouteOwners = [
  ...new Set([...(routeRegistry?.[1].matchAll(/entrypoint:\s*["']\.\/(src\/pages\/[^"']+)["']/g) ?? [])].map(match => match[1])),
  "src/site/config/locale.ts",
  "src/site/config/locale-navigation.ts",
  "src/site/config/url-policy.ts",
];
if (!routeRegistry || requiredPublicRouteOwners.length <= 3) {
  report.error("I18N-TOPOLOGY-003", "Public route registry is missing", { file: "astro.config.mjs" });
}

for (const rel of requiredPublicRouteOwners) {
  if (!fs.existsSync(path.join(root, rel))) {
    report.error(
      "I18N-TOPOLOGY-001",
      `Missing canonical locale-aware route/navigation owner: ${rel}`,
      { file: rel },
    );
  }
}

// Non-default locale routes are injected from the registry; physical locale trees remain forbidden.
for (const locale of locales.filter(value => value !== defaultLocale)) {
  const rel = `src/pages/${locale}`;
  if (fs.existsSync(path.join(root, rel))) {
    report.error(
      "I18N-TOPOLOGY-002",
      `Physical locale route tree must stay absent: ${rel}. Localized public routes are generated from the shared root route implementation.`,
      { file: rel },
    );
  }
}

report.finish({
  passMessage: "Platform i18n topology verification PASS",
  extra: {
    defaultLocale,
    injectedLocales: locales.filter(value => value !== defaultLocale),
    sharedRouteOwners: requiredPublicRouteOwners.length,
  },
});
