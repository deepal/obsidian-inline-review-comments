import { COMMENTED_TEXT_CLASS } from "./commented-text";

export interface Point { node: Node; offset: number }

const SKIP = ".irc-inline-avatar, .irc-margin-layer, script, style";
const SHOW_TEXT = 4;

/**
 * Wraps the text between two points in `.irc-commented-text` spans, one per
 * text node, without touching other elements, so links and listeners keep their
 * identity. Returns a function that unwraps them again. Only the displayed DOM
 * changes; the note is never written.
 */
export function wrapCommentedText(start: Point, end: Point): () => void {
	const doc = start.node.ownerDocument;
	if (!doc) return () => {};
	const range = doc.createRange();
	range.setStart(start.node, start.offset);
	range.setEnd(end.node, end.offset);
	const nodes: Text[] = [];
	const root = range.commonAncestorContainer;
	if (root.nodeType === 3) nodes.push(root as Text);
	else {
		const walker = doc.createTreeWalker(root, SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (range.intersectsNode(node)) nodes.push(node as Text);
		}
	}
	const spans: HTMLElement[] = [];
	for (const node of nodes) {
		if (node.parentElement?.closest(SKIP)) continue;
		const from = node === range.startContainer ? range.startOffset : 0;
		const to = node === range.endContainer ? range.endOffset : node.length;
		if (from >= to || !node.data.slice(from, to).trim()) continue;
		let part = node;
		if (from > 0) part = node.splitText(from);
		if (to - from < part.length) part.splitText(to - from);
		const span = doc.defaultView!.createSpan();
		span.classList.add(COMMENTED_TEXT_CLASS);
		part.parentNode?.insertBefore(span, part);
		span.appendChild(part);
		spans.push(span);
	}
	return () => {
		for (const span of spans) {
			const parent = span.parentNode;
			if (!parent) continue;
			while (span.firstChild) parent.insertBefore(span.firstChild, span);
			span.remove();
			parent.normalize();
		}
	};
}
