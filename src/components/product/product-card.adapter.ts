import type { MediaValue } from "emdash";
import type { TermListItem } from "@components/content";
import type { ProductCardDataProps } from "./product-card";
import type { ProductAttribute } from "./product-meta";

export interface ProductCardSource {
	data: {
		title: string;
		excerpt?: string | null;
        manufacturer?: string | null;
        origin?: string | null;
		featured_image?: MediaValue | string | null;
	};
}

export interface ProductCardAdapterOptions {
	href: string;
	attributes?: readonly ProductAttribute[];
	types?: readonly TermListItem[];
	tags?: readonly TermListItem[];
}

/**
 * Pure adapter from the EmDash Product shape to the ProductCard presentation contract.
 * Query, request, cache, URL policy and Product field discovery remain caller-owned.
 */
export function toProductCardProps(
	product: ProductCardSource,
	{
		href,
		attributes = [
            {label:"Hãng",values:product.data.manufacturer?[product.data.manufacturer]:[]},
            {label:"Xuất xứ",values:product.data.origin?[product.data.origin.replace(/\.$/,"")]:[]},
        ],
		types = [],
		tags = [],
	}: ProductCardAdapterOptions,
): ProductCardDataProps {
	return {
		title: product.data.title,
		href,
		
		featuredImage: product.data.featured_image,
		attributes,
		types,
		tags,
	};
}
