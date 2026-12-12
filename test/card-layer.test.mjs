import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

const bundle = await build({
	entryPoints: ["src/card-layer.ts"], bundle: true, platform: "node", format: "esm", write: false,
	plugins: [{ name: "obsidian-host", setup(builder) {
		builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "test" }));
		builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: "export function setIcon() {} export class Component { load() {} unload() {} } export class Notice {} export class Scope {}" }));
	} }],
});
const { CardLayer } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

for (const position of ["static", "relative", "absolute"]) {
	test(`layer teardown restores a ${position} container`, () => {
		const classes = new Set(["existing-class"]);
		let removed = false;
		const parent = {
			style: new JSDOM("").window.document.createElement("div").style,
			classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name) },
			win: { getComputedStyle: () => ({ position }) },
			createDiv: () => ({ style: { setProperty() {} }, remove() { removed = true; } }),
		};
		const layer = new CardLayer(parent, 240);
		assert.equal(classes.has("irc-positioned-container"), position === "static");
		layer.destroy();
		assert.deepEqual([...classes], ["existing-class"]);
		assert.equal(removed, true);
	});
}

function layerFixture() {
	const dom = new JSDOM(""), doc = dom.window.document, parent = doc.body;
	parent.win = dom.window;
	// Obsidian adds createDiv to every element; the layer and its spacer use it.
	dom.window.HTMLElement.prototype.createDiv = function ({ cls } = {}) { const el = this.appendChild(doc.createElement("div")); if (cls) el.className = cls; return el; };
	const layer = new CardLayer(parent, 240);
	const place = (...heights) => {
		layer.layoutItems = heights.map((_, i) => ({ key: `c${i}`, top: 0 }));
		heights.forEach((h, i) => { const card = doc.createElement("div"); Object.defineProperty(card, "offsetHeight", { value: h }); layer.cards.set(`c${i}`, card); });
		layer.layout();
	};
	const rect = (box) => ({ left: 0, top: 0, right: 0, bottom: 0, ...box });
	return { dom, doc, parent, layer, place, rect };
}

test("card max height marks the layer limited and clears it for 0 or no value", () => {
	const { dom, layer } = layerFixture();
	layer.setMaxHeight(400);
	assert.equal(layer.el.classList.contains("irc-cards-limited"), true);
	assert.equal(layer.el.style.getPropertyValue("--irc-card-max-height"), "400px");
	for (const unlimited of [0, undefined, NaN, -1]) {
		layer.setMaxHeight(400);
		layer.setMaxHeight(unlimited);
		assert.equal(layer.el.classList.contains("irc-cards-limited"), false, String(unlimited));
		assert.equal(layer.el.style.getPropertyValue("--irc-card-max-height"), "", String(unlimited));
	}
	dom.window.close();
});

test("a last card that reaches the end of the note gets a spacer clear of the status bar", () => {
	const { dom, doc, parent, layer, place, rect } = layerFixture();
	parent.getBoundingClientRect = () => rect({ left: 0, right: 1000, top: 40, bottom: 800 });
	const bar = doc.createElement("div"); bar.className = "status-bar"; doc.body.appendChild(bar);
	bar.getBoundingClientRect = () => rect({ left: 800, right: 1000, top: 776, bottom: 800 });
	place(300, 200);
	// Cards stack at 0..300 and 308..508; the bar covers 24px of the pane plus the gap.
	const spacer = layer.el.querySelector(".irc-margin-spacer");
	assert.ok(spacer);
	assert.equal(spacer.style.top, `${508 + 24 + 8 - 1}px`);
	assert.equal(layer.el.querySelectorAll(".irc-margin-spacer").length, 1);
	place(300, 250);
	assert.equal(layer.el.querySelectorAll(".irc-margin-spacer").length, 1, "the spacer is reused");
	assert.equal(layer.el.querySelector(".irc-margin-spacer").style.top, `${558 + 24 + 8 - 1}px`);
	layer.destroy();
	assert.equal(doc.querySelector(".irc-margin-spacer"), null);
	dom.window.close();
});

test("no spacer without a visible status bar over the pane, and cards are left where they are", () => {
	const { dom, doc, parent, layer, place, rect } = layerFixture();
	parent.getBoundingClientRect = () => rect({ left: 0, right: 1000, top: 40, bottom: 800 });
	place(300);
	assert.equal(layer.el.querySelector(".irc-margin-spacer"), null, "no status bar (mobile, or removed)");
	const bar = doc.createElement("div"); bar.className = "status-bar"; doc.body.appendChild(bar);
	bar.getBoundingClientRect = () => rect({});
	place(300);
	assert.equal(layer.el.querySelector(".irc-margin-spacer"), null, "status bar hidden by a theme or snippet");
	bar.getBoundingClientRect = () => rect({ left: 800, right: 1000, top: 776, bottom: 800 });
	place(300);
	assert.ok(layer.el.querySelector(".irc-margin-spacer"));
	bar.getBoundingClientRect = () => rect({});
	place(300);
	assert.equal(layer.el.querySelector(".irc-margin-spacer"), null, "the spacer goes away when the bar does");
	assert.equal([...layer.cards.values()][0].style.top, "0px");
	dom.window.close();
});

test("card width stays on the layer and leaves its parent's style alone", () => {
	const dom = new JSDOM(""), parent = dom.window.document.body;
	parent.win = dom.window;
	parent.createDiv = ({ cls }) => { const el = parent.appendChild(dom.window.document.createElement("div")); el.className = cls; return el; };
	parent.style.setProperty("--irc-card-width", "300px", "important");
	const layer = new CardLayer(parent, 180);
	assert.equal(layer.el.style.getPropertyValue("--irc-card-width"), "180px");
	layer.setWidth(360);
	assert.equal(layer.el.style.getPropertyValue("--irc-card-width"), "360px");
	assert.equal(parent.style.getPropertyValue("--irc-card-width"), "300px");
	layer.destroy();
	assert.equal(parent.style.getPropertyValue("--irc-card-width"), "300px");
	assert.equal(parent.style.getPropertyPriority("--irc-card-width"), "important");
	dom.window.close();
});
