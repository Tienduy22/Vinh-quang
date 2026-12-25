import type { PortableTextBlock } from "emdash";
import type {
	LocaleLinkData,
	NavigationItemData,
} from "@components/navigation";

export interface SiteShellIdentity {
	siteTitle: string;
	siteTagline: string;
	siteLogo: {
		url?: string;
		alt?: string;
		width?: number;
		height?: number;
	} | null;
}

export interface SiteHeaderLabels {
	home: string;
	openMenu: string;
	primaryNavigation: string;
	searchPlaceholder: string;
	languageNavigation: string;
}

export interface SiteFooterLabels {
 company: string;
 partners: string;
	home: string;
	footerNavigation: string;
	languageNavigation: string;
}

export interface LocalizedContentWidgetData {
	id: string;
	type: "content";
	title: string;
	content: PortableTextBlock[];
}

export interface LocalizedMenuWidgetData {
	id: string;
	type: "menu";
	title: string;
	items: NavigationItemData[];
}

/** Presentation-ready widget data; Base owns query/fallback policy. */
export type LocalizedWidgetData =
	| LocalizedContentWidgetData
	| LocalizedMenuWidgetData;

export interface SiteHeaderProps {
 contactItems?: NavigationItemData[]; searchItems?: NavigationItemData[];
	identity: SiteShellIdentity;
	items?: NavigationItemData[] | null;
	currentPath?: string;
	isLoggedIn?: boolean;
	homeHref: string;
	labels: SiteHeaderLabels;
	searchRouteMap: Record<string, string>;
	localeLinks?: readonly LocaleLinkData[] | null;
	menuAvailable?: boolean;
}

export interface SiteFooterProps {
 partners?: {label: string; url?: string}[];
 brandSpriteUrl?: string;
 contactItems?: NavigationItemData[];
	identity: SiteShellIdentity;
	items?: NavigationItemData[] | null;
	widgets?: readonly LocalizedWidgetData[] | null;
	currentPath?: string;
	homeHref: string;
	labels: SiteFooterLabels;
	localeLinks?: readonly LocaleLinkData[] | null;
	menuAvailable?: boolean;
}
