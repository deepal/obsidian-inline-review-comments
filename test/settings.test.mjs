import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeSettings, normalizeCardMaxHeight, legacyUsername, DEFAULT_SETTINGS } from "../src/settings-data.ts";

test("missing or invalid stored settings fall back to defaults", () => {
	for (const value of [undefined, null, [], "invalid", 42]) {
		assert.deepEqual(normalizeSettings(value), DEFAULT_SETTINGS);
	}
});

test("Explorer badges are opt-in and independent of the rendering toggle", () => {
	assert.equal(normalizeSettings({}).showExplorerBadges, false);
	assert.equal(normalizeSettings({ showExplorerBadges: "true" }).showExplorerBadges, false);
	assert.equal(normalizeSettings({ enabled: false, showExplorerBadges: true }).showExplorerBadges, true);
});

test("valid settings survive and card width stays within the supported range", () => {
	const value = normalizeSettings({ username: "Alice", enabled: false, overrideToggleComment: false, cardWidth: 999, hideCommentMarkers: "yes" });
	assert.equal("username" in value, false, "the author is not a shared setting");
	assert.equal(value.enabled, false);
	assert.equal(value.overrideToggleComment, false);
	assert.equal(value.cardWidth, 360);
	assert.equal(value.hideCommentMarkers, true);
	assert.equal(normalizeSettings({ cardWidth: NaN }).cardWidth, 240);
	assert.equal(normalizeSettings({ cardWidth: 175 }).cardWidth, 180);
	assert.equal(normalizeSettings({ cardWidth: 253 }).cardWidth, 250);
});

test("card max height defaults to no limit and snaps other values to the supported range", () => {
	assert.equal(DEFAULT_SETTINGS.cardMaxHeight, 0);
	assert.equal(normalizeSettings({}).cardMaxHeight, 0, "settings saved before this option keep unlimited cards");
	for (const value of [undefined, null, "400", NaN, Infinity, -50, 0, 5]) assert.equal(normalizeCardMaxHeight(value), 0, String(value));
	assert.equal(normalizeCardMaxHeight(400), 400);
	assert.equal(normalizeCardMaxHeight(405), 400);
	assert.equal(normalizeCardMaxHeight(60), 160, "too short to hold the header and the reply box");
	assert.equal(normalizeCardMaxHeight(2000), 800);
	assert.equal(normalizeSettings({ cardMaxHeight: 450 }).cardMaxHeight, 460);
});

// data.json written by 4.x still carries the shared author name.
test("legacy author name is read only as a prefill", () => {
	assert.equal(legacyUsername({ username: "  Alice ", enabled: true }), "Alice");
	for (const value of [undefined, null, [], "Alice", { username: 7 }, {}]) assert.equal(legacyUsername(value), "");
});
