import cloudflare from "@astrojs/cloudflare";
import { cacheCloudflare } from "@astrojs/cloudflare/cache";
import react from "@astrojs/react";
import { d1, r2, sandbox } from "@emdash-cms/cloudflare";
import { defineConfig, fontProviders } from "astro/config";
import emdash from "emdash/astro";

const siteI18n = {
  defaultLocale: "vi",
  locales: ["vi"],
};

const localizedPublicRouteRegistry = [
  { pattern: "", entrypoint: "./src/pages/index.astro" },
  { pattern: "[slug]", entrypoint: "./src/pages/[slug].astro" },
  { pattern: "bai-viet/[slug]", entrypoint: "./src/pages/bai-viet/[slug].astro" },
  { pattern: "san-pham/[slug]", entrypoint: "./src/pages/san-pham/[slug].astro" },
  { pattern: "dich-vu/[slug]", entrypoint: "./src/pages/dich-vu/[slug].astro" },
  { pattern: "category/[slug]", entrypoint: "./src/pages/category/[slug].astro" },
  { pattern: "tag/[slug]", entrypoint: "./src/pages/tag/[slug].astro" },
  { pattern: "type/[slug]", entrypoint: "./src/pages/type/[slug].astro" },
  { pattern: "line/[slug]", entrypoint: "./src/pages/line/[slug].astro" },
  { pattern: "search-gcse", entrypoint: "./src/pages/search-gcse.astro" },
  { pattern: "rss.xml", entrypoint: "./src/pages/rss.xml.ts" },
];

// Reuse the same route implementation for both URL families (no duplicate renderer).
function legacyPublicRoutes() {
  return {
    name: "vinhquang-legacy-public-routes",
    hooks: { "astro:config:setup": ({ injectRoute }) => {
      for (const [pattern, entrypoint] of [
        ["/[legacyId]/[legacySlug]", "./src/pages/bai-viet/[slug].astro"],
        ["/cuu-ho-giao-thong", "./src/pages/dich-vu/[slug].astro"],
        ["/bao-hanh-sua-chua", "./src/pages/dich-vu/[slug].astro"],
        ["/search_gcse", "./src/pages/search-gcse.astro"],
      ]) injectRoute({ pattern, entrypoint: new URL(entrypoint, import.meta.url), prerender: false });
    } },
  };
}

function localizedPublicRoutes({ defaultLocale, locales }) {
  return {
    name: "intelcloud-localized-public-routes",

    hooks: {
      "astro:config:setup": ({ injectRoute, logger }) => {
        if (!locales.every((locale) => typeof locale === "string")) {
          throw new Error(
            "IntelCloud localized public routes currently require string locale codes.",
          );
        }

        const localizedLocales = locales.filter(
          (locale) => locale !== defaultLocale,
        );

        for (const locale of localizedLocales) {
          for (const route of localizedPublicRouteRegistry) {
            const pattern = route.pattern
              ? `/${locale}/${route.pattern}`
              : `/${locale}`;

            injectRoute({
              pattern,
              entrypoint: new URL(route.entrypoint, import.meta.url),
              prerender: false,
            });
          }

          logger.info(
            `Injected ${localizedPublicRouteRegistry.length} public routes for "${locale}"`,
          );
        }
      },
    },
  };
}

export default defineConfig({
  output: "server",
  trailingSlash: "ignore",
  adapter: cloudflare(),
  // EmDash 1.6 automatically caches eligible original and resized media.
  cache: { provider: cacheCloudflare() },
  i18n: siteI18n,
  image: {
    layout: "constrained",
    responsiveStyles: true,
  },
  vite: {
    optimizeDeps: {
      exclude: ["emdash"],
    },
  },
  integrations: [
    react(),
    legacyPublicRoutes(),
    localizedPublicRoutes(siteI18n),
    emdash({
      database: d1({ binding: "DB", session: "auto" }),
      storage: r2({ binding: "MEDIA" }),
      sandboxRunner: sandbox(),
      marketplace: "https://marketplace.emdashcms.com",
    }),
  ],
  fonts: [
    {
      provider: fontProviders.google(),
      name: "Noto Serif",
      cssVariable: "--font-noto-serif",
      weights: [400, 600, 700],
      styles: ["normal"],
      subsets: ["latin", "vietnamese"],
      fallbacks: ["Georgia", "serif"],
    },
    {
      provider: fontProviders.google(),
      name: "JetBrains Mono",
      cssVariable: "--font-jetbrains-mono",
      weights: [400, 500],
      styles: ["normal"],
      subsets: ["latin"],
      fallbacks: ["monospace"],
    },
  ],
  devToolbar: { enabled: false },
});
