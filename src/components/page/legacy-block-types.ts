import type { PortableTextBlock } from "emdash";
export interface PageLayoutHeroV1Block {
  _type: "hero";
  _version: 1;
  _key: string;
  "eyebrow"?: string | null;
  "title": string;
  "summary"?: string | null;
  "image"?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown> } } | null;
  "cta_label"?: string | null;
  "cta_url"?: string | null;
  "align"?: "left" | "center" | null;
}

export type PageLayoutHeroBlock = PageLayoutHeroV1Block;

export interface PageLayoutFeatureGridV1Block {
  _type: "feature_grid";
  _version: 1;
  _key: string;
  "heading": string;
  "intro"?: string | null;
  "items"?: { "title": string; "description"?: string | null; "link_label"?: string | null; "link_url"?: string | null }[] | null;
}

export type PageLayoutFeatureGridBlock = PageLayoutFeatureGridV1Block;

export interface PageLayoutMediaTextV1Block {
  _type: "media_text";
  _version: 1;
  _key: string;
  "heading": string;
  "body"?: PortableTextBlock[] | null;
  "image"?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: { id: string; src?: string; alt?: string; width?: number; height?: number; filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number; provider?: string; previewUrl?: string; meta?: Record<string, unknown> } } | null;
  "image_position"?: "left" | "right" | null;
}

export type PageLayoutMediaTextBlock = PageLayoutMediaTextV1Block;

export interface PageLayoutStatsV1Block {
  _type: "stats";
  _version: 1;
  _key: string;
  "heading"?: string | null;
  "items"?: { "value": string; "label": string; "note"?: string | null }[] | null;
}

export type PageLayoutStatsBlock = PageLayoutStatsV1Block;

export interface PageLayoutFaqV1Block {
  _type: "faq";
  _version: 1;
  _key: string;
  "heading"?: string | null;
  "items"?: { "question": string; "answer": string }[] | null;
}

export type PageLayoutFaqBlock = PageLayoutFaqV1Block;

export interface PageLayoutCtaV1Block {
  _type: "cta";
  _version: 1;
  _key: string;
  "heading": string;
  "body"?: string | null;
  "cta_label"?: string | null;
  "cta_url"?: string | null;
  "tone"?: "default" | "accent" | "quiet" | null;
}

export type PageLayoutCtaBlock = PageLayoutCtaV1Block;

export type PageLayoutBlock = PageLayoutHeroBlock | PageLayoutFeatureGridBlock | PageLayoutMediaTextBlock | PageLayoutStatsBlock | PageLayoutFaqBlock | PageLayoutCtaBlock;

