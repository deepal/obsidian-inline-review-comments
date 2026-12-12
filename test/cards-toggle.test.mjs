import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";

const bundle = await build({
	stdin: { contents: `export * from './src/cards-toggle.ts'; export { MarkdownView } from 'obsidian';`, resolveDir: process.cwd() },
	bundle: true, platform: "node", format: "esm", write: false,
	plugins: [{ name: "host", setup(builder) {
		builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "host" }));
		builder.onLoad({ filter: /.*/, namespace: "host" }, () => ({ contents: `
export class Component {
  events = [];
  registerEvent(event) { this.events.push(event); }
  load() { this.onload(); }
  unload() { this.onunload(); this.events.forEach(event => event.off()); }
}
export class MarkdownView {
  actions = [];
  containerEl = { querySelectorAll: (selector) => this.actions.filter((el) => selector === "." + [...el.classes][0] || el.classes.has(selector.slice(1))) };
  addAction(icon, title, callback) {
    const el = { icon, title, callback, classes: new Set(), removed: false,
      classList: { add: (name) => el.classes.add(name) },
      remove: () => { el.removed = true; this.actions = this.actions.filter((other) => other !== el); } };
    this.actions.push(el);
    return el;
  }
}
export function setIcon(el, icon) { el.icon = icon; }
export function setTooltip(el, text) { el.tooltip = text; }
` }));
	} }],
});
const { CardsToggleActions, MarkdownView, TOGGLE_ACTION_CLASS } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

function fixture(t, { hidden = false } = {}) {
	const listeners = new Map();
	let leaves = [];
	const workspace = {
		on(name, callback) {
			if (!listeners.has(name)) listeners.set(name, new Set());
			listeners.get(name).add(callback);
			return { off: () => listeners.get(name).delete(callback) };
		},
		emit(name) { for (const callback of listeners.get(name) ?? []) callback(); },
		onLayoutReady: (callback) => callback(),
		iterateAllLeaves: (callback) => leaves.forEach((view) => callback({ view })),
	};
	const calls = [];
	const plugin = { app: { workspace }, settings: { cardsHidden: hidden },
		async setCardsHidden(value) { calls.push(value); plugin.settings.cardsHidden = value; actions.sync(); } };
	const actions = new CardsToggleActions(plugin);
	actions.load();
	t.after(() => actions.unload());
	return { actions, plugin, workspace, calls, open: (...views) => { leaves = views; }, total: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0) };
}

test("each open Markdown view gets one button, and non-Markdown views get none", (t) => {
	const f = fixture(t), a = new MarkdownView(), b = new MarkdownView();
	f.open(a, b, { notMarkdown: true });
	f.workspace.emit("layout-change");
	assert.equal(a.actions.length, 1);
	assert.equal(b.actions.length, 1);
	assert.ok(a.actions[0].classes.has(TOGGLE_ACTION_CLASS));
	assert.equal(a.actions[0].icon, "message-square");
	assert.equal(a.actions[0].tooltip, "Hide comment cards");
});

test("repeated layout and focus events never duplicate the button", (t) => {
	const f = fixture(t), view = new MarkdownView();
	f.open(view);
	for (const name of ["layout-change", "active-leaf-change", "file-open", "layout-change"]) f.workspace.emit(name);
	f.actions.sync();
	assert.equal(view.actions.length, 1);
});

test("a view opened later receives the button without touching the others", (t) => {
	const f = fixture(t), first = new MarkdownView(), later = new MarkdownView();
	f.open(first);
	f.workspace.emit("layout-change");
	const original = first.actions[0];
	f.open(first, later);
	f.workspace.emit("layout-change");
	assert.equal(first.actions[0], original);
	assert.equal(later.actions.length, 1);
});

test("the icon and tooltip follow the state, and a click flips it", (t) => {
	const f = fixture(t), view = new MarkdownView();
	f.open(view);
	f.workspace.emit("layout-change");
	view.actions[0].callback();
	assert.deepEqual(f.calls, [true]);
	assert.equal(view.actions[0].icon, "message-square-off");
	assert.equal(view.actions[0].tooltip, "Show comment cards");
	view.actions[0].callback();
	assert.deepEqual(f.calls, [true, false]);
	assert.equal(view.actions[0].icon, "message-square");
});

test("a button starts in the saved state after a reload", (t) => {
	const f = fixture(t, { hidden: true }), view = new MarkdownView();
	f.open(view);
	f.workspace.emit("layout-change");
	assert.equal(view.actions[0].icon, "message-square-off");
	assert.equal(view.actions[0].tooltip, "Show comment cards");
});

test("a button left by an earlier instance is replaced, not doubled", (t) => {
	const f = fixture(t), view = new MarkdownView();
	view.addAction("message-square", "stale", () => {}).classList.add(TOGGLE_ACTION_CLASS);
	f.open(view);
	f.workspace.emit("layout-change");
	assert.equal(view.actions.length, 1);
	assert.notEqual(view.actions[0].title, "stale");
});

test("closed views are forgotten and unloading removes every button and listener", (t) => {
	const f = fixture(t), a = new MarkdownView(), b = new MarkdownView();
	f.open(a, b);
	f.workspace.emit("layout-change");
	f.open(b);
	f.workspace.emit("layout-change");
	assert.equal(a.actions.length, 0);
	assert.equal(b.actions.length, 1);
	f.actions.unload();
	assert.equal(b.actions.length, 0);
	assert.equal(f.total(), 0);
});
