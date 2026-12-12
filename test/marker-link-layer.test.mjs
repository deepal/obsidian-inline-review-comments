import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { documentFixture } from "./helpers/dom.mjs";

const bundle = await build({ stdin: { contents: `
 export * from './src/drafts.ts'; export * from './src/comment-edit.ts'; export * from './src/card-layer.ts'; export * from './src/parser.ts';
 export * from './src/marker-link.ts'; export { Component } from 'obsidian';
`, resolveDir: process.cwd() }, bundle: true, platform: "node", format: "esm", write: false,
	plugins: [{ name: "host", setup(builder) {
		builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "host" }));
		builder.onLoad({ filter: /.*/, namespace: "host" }, () => ({ contents: `
 export class Component { cleanup = []; load() {} register(fn) { this.cleanup.push(fn); } unload() { for (const fn of this.cleanup.reverse()) fn(); this.cleanup = []; }
 addChild(child) { child.load(); return child; } removeChild(child) { child.unload(); return child; }
 registerDomEvent(el, event, fn) { el.addEventListener(event, fn); this.register(() => el.removeEventListener(event, fn)); } }
 export class Scope { register() {} } export class Notice {} export function setIcon() {}
` }));
	} }],
});
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
const { DraftStore, commentMarkdown, parseComments, CardLayer, commentKey, MARKER_ACTIVE_CLASS, CARD_ACTIVE_CLASS } = api;

function fixture(sources, prepare = () => {}) {
	const doc = documentFixture(), drafts = new DraftStore();
	prepare(drafts);
	const app = { scope: {}, keymap: { pushScope() {}, popScope() {} } };
	const cb = { app, drafts, sourcePath: "Note.md", onEscape() {}, onPost: async () => true, onReply: async () => true, onDelete() {}, onResolve() {}, renderBody(el, text) { el.setText(text); } };
	const layer = new CardLayer(doc.body, 240);
	const text = sources.join("\n\n");
	const threads = api.groupComments(parseComments(text), text);
	const render = (list = threads) => layer.render(list.map((thread, i) => ({ thread, top: i * 100 })), cb);
	render();
	const cards = () => layer.el.querySelectorAll(".irc-card");
	cards().forEach((card) => { card.scrolled = []; card.scrollIntoView = (options) => card.scrolled.push(options); });
	const marker = (key) => { const el = doc.body.createSpan({ cls: "irc-inline-avatar" }); el.dataset.ircMarkerKey = key; return el; };
	const enter = (el) => el.dispatchEvent(new Event("mouseenter")), leave = (el) => el.dispatchEvent(new Event("mouseleave"));
	return { doc, drafts, layer, cb, threads, render, cards, marker, enter, leave };
}

const active = (...els) => els.map((el) => el.classList.contains(MARKER_ACTIVE_CLASS));

test("hovering a card lights the markers of its whole thread and leaving puts them out", () => {
	const f = fixture([commentMarkdown("Ana", "First", null, "one") + " " + commentMarkdown("Bia", "Reply", null, "two"), commentMarkdown("Caio", "Other", null, "three")]);
	assert.equal(f.cards().length, 2);
	const [a, b, c] = ["one", "two", "three"].map(f.marker);
	f.enter(f.cards()[0]);
	assert.deepEqual(active(a, b, c), [true, true, false]);
	f.leave(f.cards()[0]);
	assert.deepEqual(active(a, b, c), [false, false, false]);
	f.enter(f.cards()[1]);
	assert.deepEqual(active(a, b, c), [false, false, true]);
});

test("a marker without an id is paired by its source range", () => {
	const f = fixture(["%% ::Ana:: No id here %%"]);
	const [comment] = parseComments("%% ::Ana:: No id here %%");
	const marker = f.marker(commentKey(comment));
	f.enter(f.cards()[0]);
	assert.deepEqual(active(marker), [true]);
	assert.equal(f.layer.cardFor(commentKey(comment)), f.cards()[0]);
});

test("highlightCard marks only the card that holds the comment and null clears it", () => {
	const f = fixture([commentMarkdown("Ana", "First", null, "one") + " " + commentMarkdown("Bia", "Reply", null, "two"), commentMarkdown("Caio", "Other", null, "three")]);
	const flags = () => f.cards().map((card) => card.classList.contains(CARD_ACTIVE_CLASS));
	f.layer.highlightCard("two");
	assert.deepEqual(flags(), [true, false]);
	f.layer.highlightCard("three");
	assert.deepEqual(flags(), [false, true]);
	f.layer.highlightCard("missing");
	assert.deepEqual(flags(), [false, false]);
	f.layer.highlightCard("one"); f.layer.highlightCard(null);
	assert.deepEqual(flags(), [false, false]);
});

test("reveal scrolls the card into view and focuses its reply box", () => {
	const f = fixture([commentMarkdown("Ana", "First", null, "one") + " " + commentMarkdown("Bia", "Reply", null, "two"), commentMarkdown("Caio", "Other", null, "three")]);
	assert.equal(f.layer.reveal("two"), true);
	const reply = f.cards()[0].querySelector(".irc-reply textarea");
	assert.ok(reply); assert.equal(f.doc.activeElement, reply);
	assert.deepEqual(f.cards()[0].scrolled, [{ block: "nearest", inline: "nearest" }]);
	assert.equal(f.cards()[1].scrolled.length, 0);
	assert.equal(f.layer.reveal("three"), true);
	assert.equal(f.doc.activeElement, f.cards()[1].querySelector(".irc-reply textarea"));
});

test("reveal without focus only scrolls, and a missing comment reveals nothing", () => {
	const f = fixture([commentMarkdown("Ana", "First", null, "one")]);
	assert.equal(f.layer.reveal("one", false), true);
	assert.equal(f.cards()[0].scrolled.length, 1);
	assert.equal(f.doc.activeElement, f.doc.body);
	assert.equal(f.layer.reveal("nope"), false);
	assert.equal(f.doc.activeElement, f.doc.body);
});

test("a card that still waits for its first text focuses the initial composer", () => {
	const f = fixture([commentMarkdown("Ana", "", null, "draft")], (drafts) => drafts.start("Note.md", "draft"));
	const card = f.cards()[0];
	assert.ok(card.querySelector(".irc-initial"));
	assert.equal(f.layer.reveal("draft"), true);
	assert.equal(f.doc.activeElement, card.querySelector(".irc-initial textarea"));
});

test("a card removed while hovered does not leave its markers lit", () => {
	const f = fixture([commentMarkdown("Ana", "First", null, "one"), commentMarkdown("Caio", "Other", null, "three")]);
	const [a, c] = ["one", "three"].map(f.marker);
	f.enter(f.cards()[0]);
	assert.deepEqual(active(a, c), [true, false]);
	f.render([f.threads[1]]);
	assert.deepEqual(active(a, c), [false, false]);
});
