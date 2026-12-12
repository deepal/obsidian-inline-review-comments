/**
 * Links a comment's inline marker (the avatar or dot in the note text) with
 * its review card in the margin: hovering either one highlights the other, and
 * clicking the marker reveals the card and focuses its reply box.
 *
 * Pure DOM, no Obsidian imports, so it can be unit-tested in plain Node. Both
 * sides share a key per comment: the marker carries `data-irc-marker-key`, and
 * every message in a card carries `data-irc-comment-key`.
 */

/** Class put on the marker(s) of the thread whose card the pointer is over. */
export const MARKER_ACTIVE_CLASS = "irc-marker-active";
/** Class put on the card of the marker the pointer is over. */
export const CARD_ACTIVE_CLASS = "irc-card-active";

/**
 * Identifies one comment on both sides of the link: its stable id when it has
 * one, else its source range. Offsets only match when marker and card were
 * parsed from the same text, which holds for the note editor and Reading view.
 */
export function commentKey(comment: { id?: string; from: number; to: number }): string {
	return comment.id ?? `${comment.from}:${comment.to}`;
}

/** What a registered margin layer offers to its markers. */
export interface LinkedLayer {
	/** Highlights the card holding the comment `key`, or clears with `null`. */
	highlightCard(key: string | null): void;
	/**
	 * The single entry point for "reveal this thread and focus its reply box".
	 * Returns false when no card holds the comment.
	 */
	reveal(key: string, focus?: boolean): boolean;
}

const layers = new WeakMap<object, LinkedLayer>();

/** Registers `layer` for every marker inside `scroller` (the layer's parent). */
export function registerLayer(scroller: object, layer: LinkedLayer): void {
	layers.set(scroller, layer);
}

export function unregisterLayer(scroller: object, layer: LinkedLayer): void {
	if (layers.get(scroller) === layer) layers.delete(scroller);
}

/** The layer whose scroller contains `node`; nested table-cell editors have none of their own. */
function layerFor(node: Node): LinkedLayer | null {
	for (let el: Node | null = node.parentNode; el; el = el.parentNode) {
		const layer = layers.get(el);
		if (layer) return layer;
	}
	return null;
}

/** The comment keys of every message in `card`, i.e. of its whole thread. */
export function cardKeys(card: ParentNode): string[] {
	return Array.from(card.querySelectorAll<HTMLElement>("[data-irc-comment-key]"), (el) => el.dataset.ircCommentKey ?? "");
}

/** Highlights the markers of `keys` inside `scroller` and clears all others. */
export function highlightMarkers(scroller: ParentNode, keys: readonly string[]): void {
	for (const marker of Array.from(scroller.querySelectorAll<HTMLElement>("[data-irc-marker-key]"))) {
		marker.classList.toggle(MARKER_ACTIVE_CLASS, keys.includes(marker.dataset.ircMarkerKey ?? ""));
	}
}

/**
 * Makes `marker` part of the link: hovering highlights its card, clicking
 * reveals the card and focuses the reply box. Alt/Option+click is left to the
 * editor, which moves the cursor there (in Live Preview this shows the raw
 * `%% %%` text for editing).
 */
export function bindMarker(marker: HTMLElement, key: string): void {
	marker.dataset.ircMarkerKey = key;
	marker.addEventListener("mouseenter", () => layerFor(marker)?.highlightCard(key));
	marker.addEventListener("mouseleave", () => layerFor(marker)?.highlightCard(null));
	// Keep the editor from moving the cursor (and the focus) into the note.
	marker.addEventListener("mousedown", (event) => {
		if (event.altKey) return;
		event.preventDefault();
		event.stopPropagation();
	});
	marker.addEventListener("click", (event) => {
		if (event.altKey) return;
		event.preventDefault();
		event.stopPropagation();
		layerFor(marker)?.reveal(key, true);
	});
}
