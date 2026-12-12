import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const css = await readFile("styles.css", "utf8");

/** Returns the declaration block of the first rule whose selector list contains `selector`. */
function declarations(selector) {
	const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
	const rule = rules.find(([, selectors]) => selectors.replace(/\/\*[\s\S]*?\*\//g, "").split(",").map((s) => s.trim()).includes(selector));
	assert.ok(rule, `no rule for ${selector}`);
	return rule[2];
}

test("card message text and quote opt back in to selection (Obsidian sets user-select: none on body)", () => {
	for (const selector of [".irc-card .irc-body", ".irc-card .irc-quote"]) {
		const block = declarations(selector);
		assert.match(block, /(^|[\s;])user-select:\s*text\s*;/, `${selector} must set user-select: text`);
		assert.match(block, /-webkit-user-select:\s*text\s*;/, `${selector} must set -webkit-user-select: text`);
	}
});

test("buttons inside the message body and the card header stay non-selectable", () => {
	assert.match(declarations(".irc-card .irc-body button"), /(^|[\s;])user-select:\s*none\s*;/);
	for (const selector of [".irc-card-header", ".irc-card"]) {
		assert.doesNotMatch(declarations(selector), /user-select:\s*text/, `${selector} must not make the header selectable`);
	}
});

test("the inline avatar remains non-selectable", () => {
	assert.match(declarations(".irc-inline-avatar"), /user-select:\s*none\s*;/);
});

test("the card does not stop or cancel mousedown, so a drag can start a selection", async () => {
	const source = await readFile("src/card.ts", "utf8");
	assert.doesNotMatch(source, /mousedown|pointerdown|selectstart|dragstart/);
});
