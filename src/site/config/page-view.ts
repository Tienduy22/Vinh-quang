// Stable rendering DTO; independent of generated CMS schema.
import type { BylineSummary, ContentBylineCredit, TaxonomyTerm, PortableTextBlock } from "emdash";
export interface PageView {
  id: string;
  slug: string | null;
  status: string;
  title: string;
  excerpt?: string;
  featured_image?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown> } };
  seo_title?: string;
  seo_description?: string;
  legacy_id?: string;
  legacy_url?: string;
  legacy_published_at?: string;
  content?: PortableTextBlock[];
  hero_title?: string;
  hero_description?: string;
  hero_image?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown> } };
  hero_eyebrow?: string;
  hero_cta_label?: string;
  hero_cta_url?: string;
  hero_secondary_cta_label?: string;
  hero_secondary_cta_url?: string;
  hero_caption?: string;
  hero_mode?: "image" | "text-only";
  hero_slides?: { "image"?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown> } } | null; "label"?: string | null; "description"?: string | null }[];
  hero_badges?: { "label"?: string | null; "icon"?: string | null }[];
  quick_links?: { "title"?: string | null; "description"?: string | null; "url"?: string | null; "icon"?: string | null }[];
  symptom_options?: { "key"?: string | null; "title"?: string | null; "icon"?: string | null; "result_title"?: string | null; "description"?: string | null; "cta_label"?: string | null; "cta_url"?: string | null }[];
  campaign_slides?: { "badge"?: string | null; "title"?: string | null; "description"?: string | null; "image"?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown> } } | null; "cta_label"?: string | null; "cta_url"?: string | null }[];
  process_steps?: { "title"?: string | null; "description"?: string | null; "detail"?: string | null; "icon"?: string | null; "image"?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown> } } | null }[];
  facility_image?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown> } };
  facility_title?: string;
  facility_description?: string;
  facility_cta_label?: string;
  facility_cta_url?: string;
  faq_items?: { "question"?: string | null; "answer"?: string | null }[];
  featured_post_slugs?: { "post_slug"?: string | null; "label"?: string | null; "badge"?: string | null; "image"?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown> } } | null; "cta_label"?: string | null }[];
  section_headings?: { "section_key"?: string | null; "eyebrow"?: string | null; "title"?: string | null; "description"?: string | null; "cta_label"?: string | null; "cta_url"?: string | null }[];
  contact_cta_title?: string;
  contact_cta_description?: string;
  contact_cta_label?: string;
  contact_cta_url?: string;
  timeline?: { "year"?: string | null; "description"?: string | null }[];
  equipment_items?: { "title"?: string | null; "description"?: string | null; "image"?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown> } } | null }[];
  certificate_items?: { "label"?: string | null; "image"?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown> } } | null; "description"?: string | null }[];
  vehicle_brands?: { "name"?: string | null; "description"?: string | null; "url"?: string | null; "logo"?: import("emdash").MediaValue | null; "featured"?: boolean | null; "logo_contains_wordmark"?: boolean | null; "footer_order"?: number | null }[];
  form_fields?: { "name"?: string | null; "label"?: string | null; "field_type"?: string | null; "options"?: string | null; "required_label"?: string | null; "required"?: boolean | null }[];
  footer_brand_sprite?: import("emdash").MediaValue;
  post_detail_background?: import("emdash").MediaValue;
  technical_detail_intro?: string;
  symptom_result_label?: string;
  archive_topic_tags?: {term_slug?:string|null}[];
  archive_category?: string;
  notice?: string;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
  byline?: BylineSummary | null;
  bylines?: ContentBylineCredit[];
  terms?: Record<string, TaxonomyTerm[]>;
}

import groups from "./page-block-groups.json";
/** Existing templates own section order. Blocks provide grouped editor data, not arbitrary layout. */
export function pageView(input: unknown): PageView {
  const raw = (input ?? {}) as Record<string, unknown>;
  const out = { ...raw };
  if (!Object.prototype.hasOwnProperty.call(raw, "page_sections")) return out as unknown as PageView;
  const sections = Array.isArray(raw.page_sections) ? raw.page_sections : [];
  // Once migrated, block data is authoritative (including intentional empty values).
  for (const group of Object.values(groups)) for (const field of group.fields) delete out[field];
  const seen = new Set<string>();
  for (const value of sections) {
    if (!value || typeof value !== "object") continue;
    const block = value as Record<string, unknown>;
    const type = String(block._type);
    if (!Object.prototype.hasOwnProperty.call(groups, type) || block._version !== 1 || seen.has(type)) continue;
    seen.add(type);
    for (const key of groups[type as keyof typeof groups].fields) {
      if (Object.prototype.hasOwnProperty.call(block, key) && block[key] !== null) out[key] = block[key];
    }
  }
  return out as unknown as PageView;
}
