export interface InlineReviewSettings {
	enabled: boolean;
	showExplorerBadges: boolean;
	cardWidth: number;
	hideCommentMarkers: boolean;
	autoInsertOnType: boolean;
	overrideToggleComment: boolean;
	/** Cards and their margin are hidden in every note. Markers and the status bar count are unaffected. */
	cardsHidden: boolean;
}

export const DEFAULT_SETTINGS: InlineReviewSettings = {
	enabled: true,
	showExplorerBadges: false,
	cardWidth: 240,
	hideCommentMarkers: true,
	autoInsertOnType: true,
	overrideToggleComment: true,
	cardsHidden: false,
};

/** Margin cards are rendered only while the plugin is enabled and the cards are not hidden. */
export function cardsVisible(settings: Pick<InlineReviewSettings, "enabled" | "cardsHidden">): boolean {
	return settings.enabled && !settings.cardsHidden;
}

/** Only recognized, well-typed values may override defaults. */
export function normalizeSettings(raw: unknown): InlineReviewSettings {
	const data = raw !== null && typeof raw === "object" && !Array.isArray(raw)
		? raw as Record<string, unknown> : {};
	return {
		enabled: typeof data.enabled === "boolean" ? data.enabled : DEFAULT_SETTINGS.enabled,
		showExplorerBadges: data.showExplorerBadges === true,
		cardWidth: typeof data.cardWidth === "number" && Number.isFinite(data.cardWidth)
			? Math.min(360, Math.max(180, Math.round(data.cardWidth / 10) * 10)) : DEFAULT_SETTINGS.cardWidth,
		hideCommentMarkers: typeof data.hideCommentMarkers === "boolean" ? data.hideCommentMarkers : DEFAULT_SETTINGS.hideCommentMarkers,
		autoInsertOnType: typeof data.autoInsertOnType === "boolean" ? data.autoInsertOnType : DEFAULT_SETTINGS.autoInsertOnType,
		overrideToggleComment: typeof data.overrideToggleComment === "boolean" ? data.overrideToggleComment : DEFAULT_SETTINGS.overrideToggleComment,
		cardsHidden: data.cardsHidden === true,
	};
}

/**
 * The author name older versions kept in data.json. It is shared by everyone
 * syncing the vault, so it only prefills the author prompt and is dropped from
 * data.json on the next save.
 */
export function legacyUsername(raw: unknown): string {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return "";
	const username = (raw as Record<string, unknown>).username;
	return typeof username === "string" ? username.trim() : "";
}
