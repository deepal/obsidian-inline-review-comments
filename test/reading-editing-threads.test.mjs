import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { groupComments, parseComments } from "../src/parser.ts";
import { liveNoteText } from "../src/reading-text.ts";

// The note from the Phase 2 test: comments with blank lines in the body, one
// of them eight messages long, in a note several screens tall.
const note = fs.readFileSync(new URL("./fixtures/reading-editing-thread-mismatch.md", import.meta.url), "utf8");
// What the editor draws: one card per group of the parsed comments of the buffer.
const editorThreads = (text) => groupComments(parseComments(text), text).map((thread) => thread.map((c) => c.id ?? c.from));

const bundle = await build({
 entryPoints: ["src/reading-view.ts"], bundle: true, platform: "node", format: "esm", write: false,
 plugins: [{ name: "host", setup(builder) {
  builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "test" }));
  builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: `export class Component { load() {} unload() {} } export class MarkdownRenderChild {} export class Notice {} export class Scope {} export class TFile {} export const MarkdownRenderer = {}; export function setIcon() {}` }));
 } }],
});
const { ReadingViewManager } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

/** A workspace with one Markdown view; `data` is the text the view holds now. */
function workspace(view) {
 return { iterateAllLeaves(callback) { callback({ view }); } };
}
function markdownView(contains, path, data) {
 return { getViewType: () => "markdown", file: { path }, containerEl: { contains: (node) => contains === node }, getViewData: () => data };
}

/** Runs one reading draw and returns the threads it asks the card layer to show. */
function draw({ stateText, live, path = "Review.md", viewPath = path }) {
 const dom = new JSDOM("");
 const previous = globalThis.HTMLTableElement;
 globalThis.HTMLTableElement = dom.window.HTMLTableElement;
 try {
  const doc = dom.window.document, wrapper = doc.body;
  wrapper.win = dom.window;
  const block = doc.createElement("div");
  block.getBoundingClientRect = () => ({ top: 100 });
  block.instanceOf = () => false;
  doc.body.appendChild(block);
  let items = null;
  const app = { workspace: live === undefined ? { iterateAllLeaves() {} } : workspace(markdownView(wrapper, viewPath, live)) };
  const manager = new ReadingViewManager({ app, settings: { enabled: true, cardWidth: 240 }, drafts: { observe() {} } });
  manager.collectBlocks = () => [{ el: block, lineStart: 0, lineEnd: 0 }];
  const state = { wrapper, scroller: wrapper, sourcePath: path, text: stateText, tables: { update() {} },
   layer: { setWidth() {}, setLeft() {}, render(value) { items = value; } } };
  manager.draw(state);
  return { items, state, manager };
 } finally { globalThis.HTMLTableElement = previous; dom.window.close(); }
}
const ids = (items) => items.map((item) => item.thread.map((c) => c.id ?? c.from));

test("the fixture has the threads the editor draws", () => {
 // 11 comments; the back-to-back ones are one thread: 8 messages, then 3 single ones.
 assert.deepEqual(editorThreads(note).map((thread) => thread.length), [8, 1, 1, 1]);
});

test("reading draws the same threads as the editor for the test note", () => {
 const { items } = draw({ stateText: note, live: note });
 assert.deepEqual(ids(items), editorThreads(note));
});

test("reading follows the note when the last rendered section carries an older text", () => {
 // A thread was added at the end while the reading pane was scrolled to the
 // top: the new section never attached, so the pane still held the old text.
 const edited = `${note}\nNew paragraph %% ::Reviewer:: A new thread. %%\n`;
 assert.equal(editorThreads(edited).length, 5);
 const { items, state } = draw({ stateText: note, live: edited });
 assert.deepEqual(ids(items), editorThreads(edited));
 assert.equal(state.text, edited);
});

test("reading keeps the section text when no Markdown view owns the pane", () => {
 // Hover previews and embeds are not workspace leaves of their own.
 assert.deepEqual(ids(draw({ stateText: note }).items), editorThreads(note));
 // A view of another note must not lend its text.
 const { items } = draw({ stateText: note, live: "%% ::Other:: other %%", viewPath: "Other.md" });
 assert.deepEqual(ids(items), editorThreads(note));
});

test("a changed note redraws only the reading panes of that note", () => {
 const manager = new ReadingViewManager({});
 const drawn = [];
 manager.schedule = (state) => drawn.push(state.sourcePath);
 manager.states.set({ id: 1 }, { sourcePath: "Review.md" });
 manager.states.set({ id: 2 }, { sourcePath: "Review.md" });
 manager.states.set({ id: 3 }, { sourcePath: "Other.md" });
 manager.noteChanged("Review.md");
 assert.deepEqual(drawn, ["Review.md", "Review.md"]);
 manager.noteChanged("Missing.md");
 assert.equal(drawn.length, 2);
});

test("liveNoteText matches the view by note and by pane, and tolerates no workspace", () => {
 const wrapper = {}, other = {};
 assert.equal(liveNoteText(workspace(markdownView(wrapper, "A.md", "text")), wrapper, "A.md"), "text");
 assert.equal(liveNoteText(workspace(markdownView(wrapper, "A.md", "text")), wrapper, "B.md"), null);
 assert.equal(liveNoteText(workspace(markdownView(other, "A.md", "text")), wrapper, "A.md"), null);
 assert.equal(liveNoteText(workspace({ ...markdownView(wrapper, "A.md", "text"), getViewType: () => "canvas" }), wrapper, "A.md"), null);
 assert.equal(liveNoteText(workspace({ ...markdownView(wrapper, "A.md", "text"), file: null }), wrapper, "A.md"), null);
 assert.equal(liveNoteText(undefined, wrapper, "A.md"), null);
});
