import { Component } from "obsidian";
import { buildCard, CardCallbacks } from "./card";
import { ParsedComment } from "./parser";
import { CARD_ACTIVE_CLASS, cardKeys, highlightMarkers, LinkedLayer, registerLayer, unregisterLayer } from "./marker-link";

export interface AnchorItem {
	/** One or more back-to-back comments rendered as a single threaded card. */
	thread: ParsedComment[];
	/** Desired top, in pixels relative to the layer element. */
	top: number;
}

/** Vertical gap kept between stacked cards. */
const STACK_GAP = 8;

/**
 * Owns the absolutely-positioned `.irc-margin-layer` element and the review
 * cards inside it. Reconciles cards across updates (so scrolling doesn't
 * rebuild the DOM) and stacks them so they never overlap.
 */
export class CardLayer implements LinkedLayer {
	readonly el: HTMLElement;
	private ownsPositioning = false;
	private cards = new Map<string, HTMLElement>();
	private owners = new Map<string, Component>();
	private layoutItems: Array<{ key: string; top: number }> = [];
	private resizeObserver: ResizeObserver;
	/** Card under the pointer, whose thread has its markers highlighted. */
	private hovered: HTMLElement | null = null;

	constructor(private readonly parent: HTMLElement, widthPx: number) {
		// The layer is an absolutely-positioned child of the scroll container so
		// it scrolls natively with the content. That requires the scroller to be
		// a positioning context; make it one if it isn't (relative without
		// offsets doesn't change layout).
		if (parent.win.getComputedStyle(parent).position === "static") {
			parent.classList.add("irc-positioned-container");
			this.ownsPositioning = true;
		}
		this.el = parent.createDiv({ cls: "irc-margin-layer" });
		this.resizeObserver = new ResizeObserver(() => this.layout());
		this.setWidth(widthPx);
		registerLayer(parent, this);
	}

	setWidth(widthPx: number): void {
		this.el.style.setProperty("--irc-card-width", `${widthPx}px`);
	}

	/** Left edge of the cards in the parent's padding-box coordinates. */
	setLeft(leftPx: number): void {
		this.el.style.setProperty("--irc-card-left", `${leftPx}px`);
	}

	private static key(thread: ParsedComment[]): string {
		return JSON.stringify(thread.map((c) => [c.from, c.author, c.body, c.quote, c.id]));
	}

	/** Reconciles cards to `items`, then positions them with collision avoidance. */
	render(items: AnchorItem[], cb: CardCallbacks): void {
		const doc = this.el.ownerDocument;
		const focused = doc.activeElement;
		const input = focused?.tagName === "TEXTAREA" && this.el.contains(focused) ? focused as HTMLTextAreaElement : null;
		const focusKey = input?.closest<HTMLElement>("[data-irc-composer-key]")?.dataset.ircComposerKey;
		const selection = input ? [input.selectionStart, input.selectionEnd, input.selectionDirection] as const : null;
		const itemKey = (thread: ParsedComment[]) => JSON.stringify([cb.sourcePath, CardLayer.key(thread)]);
		const seen = new Set<string>();

		for (const item of items) {
			const key = itemKey(item.thread);
			seen.add(key);
			if (!this.cards.has(key)) {
				const owner = new Component();
				owner.load();
				this.owners.set(key, owner);
				const card = buildCard(item.thread, cb, owner);
				this.el.appendChild(card);
				this.resizeObserver.observe(card);
				this.linkCard(card);
				this.cards.set(key, card);
			}
		}

		// Drop cards that are no longer present.
		for (const [key, card] of this.cards) {
			if (!seen.has(key)) {
				this.unlinkCard(card);
				this.resizeObserver.unobserve(card);
				card.remove();
				this.owners.get(key)?.unload();
				this.owners.delete(key);
				this.cards.delete(key);
			}
		}

		this.layoutItems = items.map((item) => ({ key: itemKey(item.thread), top: item.top }));
		this.layout();
		if (focusKey && input && !input.isConnected) {
			const replacement = Array.from(this.el.querySelectorAll<HTMLElement>("[data-irc-composer-key]")).find((el) => el.dataset.ircComposerKey === focusKey)?.querySelector("textarea");
			queueMicrotask(() => {
				if (!replacement?.isConnected || (doc.activeElement !== doc.body && doc.activeElement !== input)) return;
				replacement.focus({ preventScroll: true });
				if (selection) replacement.setSelectionRange(...selection);
			});
		}
	}

	/** Re-stack after async Markdown rendering or a user resizing a textarea. */
	private layout(): void {
		let prevBottom = -Infinity;
		for (const item of [...this.layoutItems].sort((a, b) => a.top - b.top)) {
			const card = this.cards.get(item.key);
			if (!card) continue;
			const top = Math.max(item.top, prevBottom + STACK_GAP);
			card.style.top = `${top}px`;
			prevBottom = top + card.offsetHeight;
		}
	}

	/** Hovering a card highlights the markers of its thread in the note. */
	private linkCard(card: HTMLElement): void {
		card.addEventListener("mouseenter", () => {
			this.hovered = card;
			highlightMarkers(this.parent, cardKeys(card));
		});
		card.addEventListener("mouseleave", () => this.unlinkCard(card));
	}

	/** Drops the marker highlight of `card`, which the pointer left or which is being removed. */
	private unlinkCard(card: HTMLElement): void {
		if (this.hovered !== card) return;
		this.hovered = null;
		highlightMarkers(this.parent, []);
	}

	/** The card holding the comment `key`, if it is rendered. */
	cardFor(key: string): HTMLElement | null {
		for (const card of this.cards.values()) if (cardKeys(card).includes(key)) return card;
		return null;
	}

	/** Gives the card holding `key` the highlight border (or clears it with `null`). */
	highlightCard(key: string | null): void {
		const target = key === null ? null : this.cardFor(key);
		for (const card of this.cards.values()) card.classList.toggle(CARD_ACTIVE_CLASS, card === target);
	}

	/**
	 * Reveals the thread of the comment `key`: scrolls its card into view and
	 * focuses the reply box so the user can type at once. This is the single
	 * entry point used by marker clicks; code that must first expand or unhide
	 * a card (collapsed cards, hidden cards) belongs here, before the card is
	 * looked up. Returns false when no card holds the comment.
	 */
	reveal(key: string, focus = true): boolean {
		const card = this.cardFor(key);
		if (!card) return false;
		card.scrollIntoView({ block: "nearest", inline: "nearest" });
		if (focus) (card.querySelector<HTMLTextAreaElement>(".irc-reply textarea") ?? card.querySelector<HTMLTextAreaElement>(".irc-initial textarea"))?.focus({ preventScroll: true });
		return true;
	}

	clear(): void {
		if (this.hovered) this.unlinkCard(this.hovered);
		this.layoutItems = [];
		for (const owner of this.owners.values()) owner.unload();
		this.owners.clear();
		for (const card of this.cards.values()) card.remove();
		this.resizeObserver.disconnect();
		this.cards.clear();
	}

	destroy(): void {
		unregisterLayer(this.parent, this);
		this.clear();
		this.el.remove();
		if (this.ownsPositioning) this.parent.classList.remove("irc-positioned-container");
	}
}
