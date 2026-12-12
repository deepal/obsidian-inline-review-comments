import assert from "node:assert/strict";
import { test } from "node:test";
import { CollapseState, collapsedSummary, normalizeCollapsed, threadKey, threadKeys } from "../src/collapse-state.ts";
import { normalizeSettings } from "../src/settings-data.ts";
import { groupComments, parseComments } from "../src/parser.ts";

// Same shape as commentMarkdown() in src/comment-edit.ts, which Node cannot load without a bundler.
const commentMarkdown = (author, text, quote, id) => `%% ${author ? `::${author}:: ` : ""}${quote ? `{quote}${quote}{/quote} ` : ""}${text}${id ? ` <!-- aio-comment:${id} -->` : ""} %%`;
const threads = (text) => groupComments(parseComments(text), text);
const two = commentMarkdown("Alice", "First", null, "one") + "\n\n" + commentMarkdown("Bob", "Second", "A quoted passage", "two");

function store(initial = {}) {
	const state = { data: normalizeCollapsed(initial), saves: 0, redraws: 0 };
	state.collapse = new CollapseState({ collapsed: () => state.data, save: async () => { state.saves++; }, redraw: () => { state.redraws++; } });
	return state;
}

test("stored collapsed threads keep only well-typed, non-empty, unique keys", () => {
	assert.deepEqual(normalizeCollapsed({ "A.md": ["x", "x", 3, ""], "B.md": [], "C.md": "x", "D.md": ["y"] }), { "A.md": ["x"], "D.md": ["y"] });
	for (const value of [undefined, null, [], "x", 4]) assert.deepEqual(normalizeCollapsed(value), {});
	assert.deepEqual(normalizeSettings({ collapsedThreads: { "A.md": ["x"] } }).collapsedThreads, { "A.md": ["x"] });
	assert.deepEqual(normalizeSettings({}).collapsedThreads, {});
});

test("a thread is keyed by the id of its first comment, with a text fallback for legacy comments", () => {
	const [first, second] = threads(two);
	assert.equal(threadKey(first), "one");
	assert.equal(threadKey(second), "two");
	const legacy = threads("%% ::Alice:: Old one %%\n\n%% ::Alice:: Old two %%");
	assert.match(threadKey(legacy[0]), /^text:/);
	assert.notEqual(threadKey(legacy[0]), threadKey(legacy[1]));
	assert.equal(threadKey(threads("%% ::Alice:: Old one %%")[0]), threadKey(legacy[0]));
	assert.deepEqual(threadKeys(two), ["one", "two"]);
	assert.deepEqual(threadKeys(two, (thread) => thread[0].id === "one"), ["two"]);
});

test("the collapsed line shows the first words of the comment, else of the quote", () => {
	const [first, second] = parseComments(commentMarkdown("Alice", "  Line one\n\nline   two  ", null, "a") + commentMarkdown("Bob", "", "Only a  quote", "b"));
	assert.equal(collapsedSummary(first), "Line one line two");
	assert.equal(collapsedSummary(second), "Only a quote");
	assert.equal(collapsedSummary(parseComments("%%  %%")[0]), "(Empty comment)");
	const long = collapsedSummary(parseComments(commentMarkdown("A", "word ".repeat(60), null, "c"))[0], 40);
	assert.equal(long, `${"word ".repeat(8).trim()}…`);
	assert.equal(collapsedSummary(parseComments(commentMarkdown("A", "x".repeat(300), null, "d"))[0], 40), `${"x".repeat(40)}…`);
});

test("collapsing is per note and per thread, saves once, and a no-op saves nothing", () => {
	const s = store(), [first, second] = threads(two);
	s.collapse.set("A.md", [threadKey(first)], true);
	assert.deepEqual(s.data, { "A.md": ["one"] }); assert.equal(s.saves, 1); assert.equal(s.redraws, 1);
	assert.equal(s.collapse.isCollapsed("A.md", first), true);
	assert.equal(s.collapse.isCollapsed("A.md", second), false);
	assert.equal(s.collapse.isCollapsed("B.md", first), false);
	s.collapse.set("A.md", ["one"], true);
	assert.equal(s.saves, 1); assert.equal(s.redraws, 1);
	assert.equal(s.collapse.apply("A.md", ["two"], true), true); assert.equal(s.redraws, 1, "apply never redraws");
	s.collapse.set("A.md", ["one", "two"], false);
	assert.deepEqual(s.data, {}, "an emptied note leaves no entry");
});

test("unsaved notes keep their state for the session only", () => {
	const s = store(), [first] = threads(two);
	s.collapse.set("untitled:1", ["one"], true);
	assert.equal(s.collapse.isCollapsed("untitled:1", first), true);
	assert.deepEqual(s.data, {}); assert.equal(s.saves, 0);
});

test("the state survives reloading the plugin: it round-trips through data.json", () => {
	const s = store(), [first, second] = threads(two);
	s.collapse.set("Folder/Note.md", [threadKey(second)], true);
	const reloaded = store(JSON.parse(JSON.stringify(normalizeSettings({ collapsedThreads: s.data }))).collapsedThreads);
	assert.equal(reloaded.collapse.isCollapsed("Folder/Note.md", second), true);
	assert.equal(reloaded.collapse.isCollapsed("Folder/Note.md", first), false);
});

test("a reply expands its thread, a thread resolved meanwhile is forgotten, and the first draw changes nothing", () => {
	const s = store({ "A.md": ["one", "two", "gone"] });
	s.collapse.observe("A.md", threads(two), true);
	assert.deepEqual(s.data["A.md"], ["one", "two", "gone"], "first sight only records a baseline");
	const withReply = two + " " + commentMarkdown("Carol", "A reply", null, "three");
	s.collapse.observe("A.md", threads(withReply), true);
	assert.deepEqual(s.data["A.md"], ["one", "gone"], "thread two gained a comment and opened");
	s.collapse.observe("A.md", threads(commentMarkdown("Alice", "First", null, "one")), true);
	assert.deepEqual(s.data["A.md"], ["one", "gone"].filter((key) => key !== "two"), "thread two left the note");
	s.collapse.observe("A.md", [], true);
	assert.deepEqual(s.data["A.md"], ["gone"], "only keys seen before are dropped; unknown ones stay");
	s.collapse.observe("B.md", [], true);
	assert.deepEqual(s.data["A.md"], ["gone"]);
});

test("a note's state follows a rename, is dropped on delete, and expand-all clears it", () => {
	const s = store({ "A.md": ["one"], "B.md": ["x"] });
	s.collapse.rename("A.md", "C.md");
	assert.deepEqual(s.data, { "B.md": ["x"], "C.md": ["one"] });
	s.collapse.remove("B.md");
	assert.deepEqual(s.data, { "C.md": ["one"] });
	const saves = s.saves, redraws = s.redraws;
	s.collapse.clear("C.md");
	assert.deepEqual(s.data, {}); assert.equal(s.saves, saves + 1); assert.equal(s.redraws, redraws + 1);
	s.collapse.clear("C.md");
	assert.equal(s.redraws, redraws + 1);
});
