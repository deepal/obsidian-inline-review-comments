import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { build } from "esbuild";
import { DEFAULT_SETTINGS, normalizeSettings } from "../src/settings-data.ts";

const bundle = await build({ stdin: { contents: `
export * from './src/commented-text.ts'; export * from './src/highlight-commented-text.ts';
export * from './src/rendered-markers.ts'; export * from './src/parser.ts';
export {EditorState} from '@codemirror/state';
`, resolveDir: process.cwd() }, bundle: true, platform: "node", format: "esm", write: false,
 plugins: [{ name: "host", setup(b) {
  b.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "host" }));
  b.onLoad({ filter: /.*/, namespace: "host" }, () => ({ resolveDir: process.cwd(), contents: `
import {StateField} from '@codemirror/state';
export const editorInfoField=StateField.define({create:()=>({}),update:v=>v});
export const editorLivePreviewField=StateField.define({create:()=>true,update:v=>v});
export class MarkdownRenderChild { constructor(el){this.containerEl=el;} }
export class Component {} export class Notice {} export class Scope {} export function setIcon() {}
` }));
 } }],
});
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
const { commentedRange, createHighlightCommentedTextExtension, RenderedMarkerManager, parseComments, EditorState } = api;

const note = (phrase, author = "Ana") => `%% ::${author}:: {quote}${phrase}{/quote} Please review. %%`;

test("the option is off by default and only a boolean overrides it", () => {
	assert.equal(DEFAULT_SETTINGS.highlightCommentedText, false);
	assert.equal(normalizeSettings({}).highlightCommentedText, false);
	assert.equal(normalizeSettings({ highlightCommentedText: true }).highlightCommentedText, true);
	assert.equal(normalizeSettings({ highlightCommentedText: "yes" }).highlightCommentedText, false);
});

test("the range is the quote that ends at the marker, not the first copy of the text", () => {
	const text = `The cat sat. The cat${note("The cat")} ran.`;
	const [comment] = parseComments(text);
	const range = commentedRange(text, comment);
	assert.deepEqual(range, { from: text.indexOf("The cat", 1), to: text.indexOf("The cat", 1) + 7 });
	assert.equal(text.slice(range.from, range.to), "The cat");
	assert.notEqual(range.from, 0, "the first occurrence must not be chosen");
});

test("whitespace between the quote and the marker is skipped", () => {
	const text = `Some words  \n${note("Some words")}`;
	const range = commentedRange(text, parseComments(text)[0]);
	assert.equal(text.slice(range.from, range.to), "Some words");
});

test("no range for a comment without a quote, a reply, or a quote that no longer matches", () => {
	const plain = "Text %% ::Ana:: no quote %%";
	assert.equal(commentedRange(plain, parseComments(plain)[0]), null);
	const thread = `Hello world${note("Hello world")} %% ::Bo:: reply %%`;
	const [first, reply] = parseComments(thread);
	assert.ok(commentedRange(thread, first));
	assert.equal(commentedRange(thread, reply), null);
	const edited = `Hello there${note("Hello world")}`;
	assert.equal(commentedRange(edited, parseComments(edited)[0]), null);
	const empty = "Text%% {quote}{/quote} body %%";
	assert.equal(commentedRange(empty, parseComments(empty)[0]), null);
	assert.equal(commentedRange(`${note("past the start")}`, parseComments(note("past the start"))[0]), null);
});

function editor(text, settings = {}) {
	const plugin = { settingsVersion: 0, settings: { ...DEFAULT_SETTINGS, highlightCommentedText: true, ...settings } };
	const field = createHighlightCommentedTextExtension(plugin);
	const state = EditorState.create({ doc: text, extensions: [field] });
	const marked = (s = state) => { const out = []; s.field(field).decorations.between(0, s.doc.length, (from, to, value) => { out.push([s.sliceDoc(from, to), value.spec.class, from]); }); return out; };
	return { plugin, field, state, marked };
}

test("the editor paints the quoted passage without changing the note", () => {
	const text = `A cat. A cat${note("A cat")} done. Other${note("Other", "Bo")}`;
	const on = editor(text), off = editor(text, { highlightCommentedText: false });
	assert.deepEqual(on.marked().map(([s, c]) => [s, c]), [["A cat", "irc-commented-text"], ["Other", "irc-commented-text"]]);
	assert.equal(on.marked()[0][2], text.indexOf("A cat", 1), "anchored at the marker");
	assert.deepEqual(off.marked(), []);
	// Saved text is byte-identical with the option on or off.
	assert.equal(on.state.doc.toString(), text);
	assert.equal(off.state.doc.toString(), text);
	assert.equal(on.state.doc.toString(), off.state.doc.toString());
	assert.equal(Buffer.compare(Buffer.from(on.state.doc.toString()), Buffer.from(off.state.doc.toString())), 0);
});

test("the highlight follows edits, goes away with the comment and tolerates a missing quote", () => {
	const text = `A cat${note("A cat")} and a plain %% ::Ana:: no quote %% line`;
	const f = editor(text);
	assert.equal(f.marked().length, 1, "the comment without a quote is simply not painted");
	const comment = parseComments(text)[0];
	// Resolving a thread deletes the comment: the highlight goes with it.
	const resolved = f.state.update({ changes: { from: comment.from, to: comment.to, insert: "" } }).state;
	assert.deepEqual(f.marked(resolved), []);
	assert.equal(resolved.doc.toString(), text.slice(0, comment.from) + text.slice(comment.to));
	// Typing before the passage moves the range with it.
	const typed = f.state.update({ changes: { from: 0, insert: "Intro. " } }).state;
	assert.deepEqual(f.marked(typed).map(([s]) => s), ["A cat"]);
	assert.equal(f.marked(typed)[0][2], 7);
});

test("the setting is read when the settings version changes", () => {
	const text = `A cat${note("A cat")}`;
	const f = editor(text, { highlightCommentedText: false });
	assert.deepEqual(f.marked(), []);
	f.plugin.settings.highlightCommentedText = true; f.plugin.settingsVersion++;
	assert.equal(f.marked(f.state.update({}).state).length, 1);
	f.plugin.settings.enabled = false; f.plugin.settingsVersion++;
	assert.deepEqual(f.marked(f.state.update({}).state), []);
});

function reading(text, html, settings = {}) {
	const dom = new JSDOM(`<div class="markdown-reading-view"><div class="markdown-preview-view"><div id="root">${html}</div></div></div>`, { pretendToBeVisual: true });
	const win = dom.window, doc = win.document, frames = new Map(); let next = 0;
	Object.defineProperty(win.HTMLElement.prototype, "win", { get() { return this.ownerDocument.defaultView; } });
	win.Node.prototype.instanceOf = function (type) { return this instanceof this.ownerDocument.defaultView[type.name]; };
	globalThis.HTMLTableElement = win.HTMLTableElement;
	Object.defineProperty(win.Document.prototype, "win", { get() { return this.defaultView; } });
	win.createSpan = () => doc.createElement("span");
	win.Node.prototype.createSpan = function () { const span = doc.createElement("span"); this.appendChild(span); return span; };
	win.requestAnimationFrame = (cb) => { frames.set(++next, cb); return next; };
	win.cancelAnimationFrame = (id) => frames.delete(id);
	const plugin = { settings: { ...DEFAULT_SETTINGS, highlightCommentedText: true, ...settings } }, manager = new RenderedMarkerManager(plugin), root = doc.getElementById("root");
	const children = [];
	manager.handleBlock(root, { getSectionInfo: () => ({ text, lineStart: 0, lineEnd: text.split("\n").length - 1 }), addChild: (c) => children.push(c) });
	children[0].onload();
	const flush = async () => {
		for (let i = 0; i < 12; i++) {
			await new Promise((r) => setImmediate(r));
			if (!frames.size) return;
			const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach((cb) => cb());
		}
		assert.fail("redraws must settle");
	};
	const painted = () => [...root.querySelectorAll(".irc-commented-text")];
	const plain = () => { const copy = root.cloneNode(true); copy.querySelectorAll(".irc-inline-avatar").forEach((m) => m.remove()); copy.normalize(); return copy.innerHTML; };
	return { dom, root, plugin, manager, flush, painted, plain, close() { manager.destroy(); dom.window.close(); } };
}

test("Reading view paints the passage before the marker, not an earlier copy, and unpaints when the option goes off", async () => {
	const text = `The cat sat. The cat${note("The cat")} ran.`;
	const original = "<p>The cat sat. The cat ran.</p>";
	const f = reading(text, original); await f.flush();
	const spans = f.painted();
	assert.equal(spans.length, 1);
	assert.equal(spans[0].textContent, "The cat");
	assert.equal(spans[0].previousSibling.textContent, "The cat sat. ", "the second copy is the one painted");
	assert.equal(f.plain().replace(/<span class="irc-commented-text">(.*?)<\/span>/g, "$1"), original);
	f.plugin.settings.highlightCommentedText = false; f.manager.refresh(); await f.flush();
	assert.equal(f.painted().length, 0);
	assert.equal(f.plain(), original, "text nodes are restored");
	f.plugin.settings.highlightCommentedText = true; f.manager.refresh(); await f.flush();
	assert.equal(f.painted().length, 1);
	f.close();
});

test("Reading view paints across formatting and tolerates comments without a quote", async () => {
	const text = `Say **bold move${note("bold move")}** now and %% ::Ana:: bare %% more`;
	const f = reading(text, "<p>Say <strong>bold move</strong> now and more</p>"); await f.flush();
	assert.deepEqual(f.painted().map((s) => s.textContent), ["bold move"]);
	assert.equal(f.root.querySelectorAll("[data-irc-rendered-marker]").length, 2, "both markers still render");
	f.close();
	const spanning = reading(`Plain **bold**${note("Plain **bold**")} tail`, "<p>Plain <strong>bold</strong> tail</p>"); await spanning.flush();
	assert.equal(spanning.painted().map((s) => s.textContent).join(""), "Plain bold");
	spanning.close();
});

test("Reading view paints nothing when the option is off or the quote does not match", async () => {
	const text = `The cat${note("The cat")} ran.`;
	const off = reading(text, "<p>The cat ran.</p>", { highlightCommentedText: false }); await off.flush();
	assert.equal(off.painted().length, 0);
	assert.equal(off.root.querySelectorAll("[data-irc-rendered-marker]").length, 1);
	off.close();
	const stale = reading(`The dog${note("The cat")} ran.`, "<p>The dog ran.</p>"); await stale.flush();
	assert.equal(stale.painted().length, 0);
	assert.equal(stale.root.querySelectorAll("[data-irc-rendered-marker]").length, 1);
	stale.close();
});
