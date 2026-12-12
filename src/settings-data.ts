/** Card max height, in pixels; 0 means no limit. Values in between snap to this range. */
export const CARD_MAX_HEIGHT_MIN = 160;
export const CARD_MAX_HEIGHT_MAX = 800;
export const CARD_MAX_HEIGHT_STEP = 20;

/** 0 (or anything unusable) stays "no limit"; other values snap to a step inside the supported range. */
export function normalizeCardMaxHeight(value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value)) return 0;
	const snapped = Math.round(value / CARD_MAX_HEIGHT_STEP) * CARD_MAX_HEIGHT_STEP;
	return snapped <= 0 ? 0 : Math.min(CARD_MAX_HEIGHT_MAX, Math.max(CARD_MAX_HEIGHT_MIN, snapped));
}

export interface InlineReviewSettings {
	enabled: boolean;
	showExplorerBadges: boolean;
	cardWidth: number;
	/** Maximum card height in pixels; 0 means no limit. */
	cardMaxHeight: number;
	hideCommentMarkers: boolean;
	autoInsertOnType: boolean;
	overrideToggleComment: boolean;
}

export const DEFAULT_SETTINGS: InlineReviewSettings = {
	enabled: true,
	showExplorerBadges: false,
	cardWidth: 240,
	cardMaxHeight: 0,
	hideCommentMarkers: true,
	autoInsertOnType: true,
	overrideToggleComment: true,
};

/** Only recognized, well-typed values may override defaults. */
export function normalizeSettings(raw: unknown): InlineReviewSettings {
	const data = raw !== null && typeof raw === "object" && !Array.isArray(raw)
		? raw as Record<string, unknown> : {};
	return {
		enabled: typeof data.enabled === "boolean" ? data.enabled : DEFAULT_SETTINGS.enabled,
		showExplorerBadges: data.showExplorerBadges === true,
		cardWidth: typeof data.cardWidth === "number" && Number.isFinite(data.cardWidth)
			? Math.min(360, Math.max(180, Math.round(data.cardWidth / 10) * 10)) : DEFAULT_SETTINGS.cardWidth,
		cardMaxHeight: normalizeCardMaxHeight(data.cardMaxHeight),
		hideCommentMarkers: typeof data.hideCommentMarkers === "boolean" ? data.hideCommentMarkers : DEFAULT_SETTINGS.hideCommentMarkers,
		autoInsertOnType: typeof data.autoInsertOnType === "boolean" ? data.autoInsertOnType : DEFAULT_SETTINGS.autoInsertOnType,
		overrideToggleComment: typeof data.overrideToggleComment === "boolean" ? data.overrideToggleComment : DEFAULT_SETTINGS.overrideToggleComment,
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
