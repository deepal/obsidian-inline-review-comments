import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

const bundle = await build({ stdin: { contents: `export * from './src/marker-link.ts'; export * from './src/inline-avatar.ts';`, resolveDir: process.cwd() }, bundle: true, platform: "node", format: "esm", write: false,
	plugins: [{ name: "host", setup(b) {
		b.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "host" }));
		b.onLoad({ filter: /.*/, namespace: "host" }, () => ({ contents: "export class Component {} export class Notice {} export class Scope {} export function setIcon() {}" }));
	} }],
});
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
const { commentKey, registerLayer, unregisterLayer, bindMarker, highlightMarkers, cardKeys, createInlineAvatar, MARKER_ACTIVE_CLASS } = api;

function fixture() {
	const dom = new JSDOM(`<div id="scroller"><div class="content"><p id="text"></p></div></div>`), win = dom.window, doc = win.document;
	win.createSpan = () => doc.createElement("span");
	win.Node.prototype.createSpan = function () { const span = doc.createElement("span"); this.appendChild(span); return span; };
	const scroller = doc.getElementById("scroller"), text = doc.getElementById("text");
	const calls = [];
	const layer = { highlightCard: (key) => calls.push(["highlight", key]), reveal: (key, focus) => { calls.push(["reveal", key, focus]); return true; } };
	registerLayer(scroller, layer);
	const marker = (key, author = "Ana") => text.appendChild(createInlineAvatar(doc, author, key));
	const fire = (el, type, init = {}) => { const event = new win.MouseEvent(type, { bubbles: true, cancelable: true, ...init }); el.dispatchEvent(event); return event; };
	return { dom, win, doc, scroller, text, calls, layer, marker, fire, close: () => dom.window.close() };
}

test("a comment key is its id, else its source range", () => {
	assert.equal(commentKey({ id: "abc", from: 3, to: 9 }), "abc");
	assert.equal(commentKey({ from: 3, to: 9 }), "3:9");
});

test("a marker without a key stays a plain avatar", () => {
	const f = fixture(), plain = createInlineAvatar(f.doc, "Ana");
	f.text.appendChild(plain);
	assert.equal(plain.dataset.ircMarkerKey, undefined);
	f.fire(plain, "mouseenter"); f.fire(plain, "click");
	assert.deepEqual(f.calls, []);
	f.close();
});

test("hovering a marker highlights its card and leaving clears it", () => {
	const f = fixture(), marker = f.marker("one");
	assert.equal(marker.dataset.ircMarkerKey, "one");
	f.fire(marker, "mouseenter");
	f.fire(marker, "mouseleave");
	assert.deepEqual(f.calls, [["highlight", "one"], ["highlight", null]]);
	f.close();
});

test("clicking a marker reveals its thread and focuses the reply, without moving the editor cursor", () => {
	const f = fixture(), marker = f.marker("one");
	const down = f.fire(marker, "mousedown");
	assert.equal(down.defaultPrevented, true);
	let reachedEditor = false;
	f.scroller.addEventListener("mousedown", () => { reachedEditor = true; });
	f.scroller.addEventListener("click", () => { reachedEditor = true; });
	f.fire(marker, "mousedown");
	const click = f.fire(marker, "click");
	assert.equal(click.defaultPrevented, true);
	assert.equal(reachedEditor, false, "the editor never sees the click");
	assert.deepEqual(f.calls, [["reveal", "one", true]]);
	f.close();
});

test("Alt+click is left to the editor so the raw comment can still be reached", () => {
	const f = fixture(), marker = f.marker("one");
	let reachedEditor = 0;
	f.scroller.addEventListener("mousedown", () => reachedEditor++);
	f.scroller.addEventListener("click", () => reachedEditor++);
	assert.equal(f.fire(marker, "mousedown", { altKey: true }).defaultPrevented, false);
	assert.equal(f.fire(marker, "click", { altKey: true }).defaultPrevented, false);
	assert.equal(reachedEditor, 2);
	assert.deepEqual(f.calls, []);
	f.close();
});

test("each marker finds the layer of its own scroller and none once it is unregistered", () => {
	const f = fixture(), marker = f.marker("one");
	const other = f.doc.createElement("div"), second = f.doc.createElement("p");
	const otherCalls = [];
	other.appendChild(second); f.doc.body.appendChild(other);
	registerLayer(other, { highlightCard: (key) => otherCalls.push(key), reveal: () => true });
	const foreign = createInlineAvatar(f.doc, "Bo", "two"); second.appendChild(foreign);
	f.fire(foreign, "mouseenter");
	assert.deepEqual(otherCalls, ["two"]); assert.deepEqual(f.calls, []);
	unregisterLayer(f.scroller, f.layer);
	f.fire(marker, "mouseenter"); f.fire(marker, "click");
	assert.deepEqual(f.calls, []);
	f.close();
});

test("a nested editor inside the scroller reaches the layer of the note", () => {
	const f = fixture(), cell = f.doc.createElement("td");
	f.text.appendChild(cell);
	const marker = cell.appendChild(createInlineAvatar(f.doc, "Ana", "cell-comment"));
	f.fire(marker, "click");
	assert.deepEqual(f.calls, [["reveal", "cell-comment", true]]);
	f.close();
});

test("hovering a card highlights every marker of its thread and only those", () => {
	const f = fixture(), a = f.marker("one"), b = f.marker("two"), c = f.marker("three");
	const card = f.doc.createElement("div");
	card.innerHTML = '<div data-irc-comment-key="one"></div><div data-irc-comment-key="two"></div>';
	assert.deepEqual(cardKeys(card), ["one", "two"]);
	c.classList.add(MARKER_ACTIVE_CLASS);
	highlightMarkers(f.scroller, cardKeys(card));
	assert.deepEqual([a, b, c].map((m) => m.classList.contains(MARKER_ACTIVE_CLASS)), [true, true, false]);
	highlightMarkers(f.scroller, []);
	assert.deepEqual([a, b, c].map((m) => m.classList.contains(MARKER_ACTIVE_CLASS)), [false, false, false]);
	f.close();
});

test("bindMarker keys markers that are created elsewhere", () => {
	const f = fixture(), span = f.doc.createElement("span");
	f.text.appendChild(span);
	bindMarker(span, "k");
	f.fire(span, "click");
	assert.deepEqual(f.calls, [["reveal", "k", true]]);
	f.close();
});
