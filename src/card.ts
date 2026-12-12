import { App, Component, setIcon } from "obsidian";
import { ParsedComment } from "./parser";
import { buildComposer } from "./composer";
import type { ComposerDraft, DraftStore } from "./drafts";
import type { Gravatar } from "./gravatar";
import { collapsedSummary } from "./collapse-state";

export interface CardCallbacks {
	app: App;
	drafts: DraftStore;
	gravatar?: Gravatar;
	sourcePath: string;
	onEscape: () => void;
	bindMessageStatus?: (message: HTMLElement, comment: ParsedComment, owner: Component) => void;
	bindStatus?: (card: HTMLElement, thread: ParsedComment[], owner: Component, replyBox: HTMLElement) => void;
	/** Invoked when the user clicks a message's delete (`×`) button. */
	onDelete: (comment: ParsedComment) => void;
	/** Invoked when the user sends a reply; `text` is the typed message body. */
	onReply: (thread: ParsedComment[], text: string) => Promise<boolean>;
	onPost: (comment: ParsedComment, text: string) => Promise<boolean>;
	onEdit: (comment: ParsedComment, text: string) => Promise<boolean>;
	/** Invoked when the user resolves the thread (deletes all its comments). */
	onResolve: (thread: ParsedComment[]) => void;
	/** Renders `markdown` into `el` (e.g. via Obsidian's MarkdownRenderer). */
	renderBody: (el: HTMLElement, markdown: string, owner?: Component) => void;
	/** Whether the thread's card is shown as a single line. */
	isCollapsed?: (thread: ParsedComment[]) => boolean;
	/** Invoked when the user collapses or expands the card; without it the card has no collapse control. */
	onToggleCollapse?: (thread: ParsedComment[], collapsed: boolean) => void;
}

/** Shows the card as one line or in full, keeping the controls' state in step. Safe to call on every render. */
export function applyCollapsed(card: HTMLElement, collapsed: boolean): void {
	card.classList.toggle("irc-collapsed", collapsed);
	card.querySelector(".irc-header-toggle")?.setAttribute("aria-expanded", String(!collapsed));
	card.querySelector(".irc-collapsed-row")?.setAttribute("aria-expanded", String(!collapsed));
}

/** Initials avatar (with Gravatar when configured) shared by the header and the collapsed line. */
function appendAvatar(parent: HTMLElement, name: string, cb: CardCallbacks, owner: Component): void {
	const avatar = parent.createSpan({ cls: "irc-avatar" });
	avatar.createSpan({ text: initials(name) });
	avatar.style.backgroundColor = colorForName(name);
	if (cb.gravatar) owner.register(cb.gravatar.bind(avatar, name));
}

/**
 * Builds a review card for a thread of one or more comments. Each
 * comment renders as a message (author + body + its own delete button); a
 * multi-comment thread stacks them with dividers, like a Google Docs thread.
 * New comments and edits use composers; Escape returns to the note without discarding drafts.
 */
export function buildCard(thread: ParsedComment[], cb: CardCallbacks, owner: Component): HTMLElement {
	const card = createDiv({ cls: "irc-card" });
	if (thread.length > 1) card.addClass("irc-thread");
	let initialBox: HTMLElement | undefined;
	const drafts: ComposerDraft[] = [];
	const collapsedRow = cb.onToggleCollapse ? buildCollapsedRow(card, thread, cb, owner) : undefined;

	thread.forEach((comment, i) => {
		const message = card.createDiv({ cls: "irc-message" });
		if (comment.id) message.dataset.ircCommentId = comment.id;
		const draft = cb.drafts.initial(cb.sourcePath, comment);
		const editDraft = draft ? undefined : cb.drafts.edit(cb.sourcePath, comment);
		if (draft) drafts.push(draft);
		if (editDraft) drafts.push(editDraft);

		const header = message.createDiv({ cls: "irc-card-header" });
		const author = header.createDiv({ cls: "irc-author" });
		if (comment.author) {
			appendAvatar(author, comment.author, cb, owner);
			author.createSpan({ cls: "irc-author-name", text: comment.author });
		} else {
			author.createSpan({ cls: "irc-author-name irc-author-anon", text: "Comment" });
		}

		// The first message's header (avatar, name and the empty space up to the buttons) collapses the card;
		// the buttons are siblings of it, so they never collapse it. Replies' authors stay plain text.
		if (i === 0 && collapsedRow) bindHeaderToggle(author, card, thread, cb, owner, collapsedRow);
		if (i === 0) {
			const resolve = header.createEl("button", {
				cls: "irc-resolve",
				attr: { "aria-label": "Resolve thread", type: "button" },
			});
			setIcon(resolve, "check");
			resolve.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				cb.onResolve(thread);
			});
		}

		const editButton = editDraft ? header.createEl("button", { cls: "irc-edit", attr: { "aria-label": "Edit comment", title: "Edit comment", type: "button" } }) : undefined;
		if (editButton && editDraft) {
			setIcon(editButton, "pencil");
			owner.registerDomEvent(editButton, "click", () => {
				editDraft.beginEdit(comment);
				body.querySelector("textarea")?.focus({ preventScroll: true });
			});
		}

		const del = header.createEl("button", {
			cls: "irc-delete",
			attr: { "aria-label": "Delete comment", type: "button" },
		});
		setIcon(del, "x");
		del.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			cb.onDelete(comment);
		});

		if (comment.quote) {
			// Show the excerpt verbatim rather than as markdown: a quoted heading
			// would otherwise render as oversized text and swamp the card.
			const quote = message.createDiv({ cls: "irc-quote" });
			quote.setText(comment.quote);
		}

		const body = message.createDiv({ cls: "irc-body" });
		const text = comment.body.trim();
		if (draft) initialBox = buildComposer(body, cb.app, owner, draft, true, (text) => cb.onPost(comment, text), cb.onEscape);
		else if (editDraft) {
			const rendered = body.createDiv({ cls: "irc-rendered-body" });
			if (text) cb.renderBody(rendered, text, owner);
			else if (!comment.quote) rendered.setText("(Empty comment)");
			const editSlot = body.createDiv({ cls: "irc-edit-slot" });
			let editOwner: Component | undefined;
			const paintEdit = () => {
				rendered.hidden = editDraft.editing;
				editSlot.hidden = !editDraft.editing;
				if (editButton) editButton.disabled = editDraft.submitting;
				if (editDraft.editing && !editOwner) {
					editOwner = owner.addChild(new Component());
					buildComposer(editSlot, cb.app, editOwner, editDraft, true, (text) => cb.onEdit(editDraft.target ?? comment, text), cb.onEscape, {
						edit: true,
						onSaved: () => editDraft.endEdit(),
						onCancel: () => { editDraft.endEdit(); if (editButton?.isConnected) editButton.focus({ preventScroll: true }); },
					});
				} else if (!editDraft.editing && editOwner) {
					owner.removeChild(editOwner);
					editOwner = undefined;
					editSlot.empty();
				}
			};
			owner.register(editDraft.subscribe(paintEdit));
			paintEdit();
		}
		if (comment.id) cb.bindMessageStatus?.(message, comment, owner);
	});

	let composer = initialBox;
	if (!composer) {
		const replyDraft = cb.drafts.reply(cb.sourcePath, thread[0]);
		drafts.push(replyDraft);
		composer = buildComposer(card, cb.app, owner, replyDraft, false, (text) => cb.onReply(thread, text), cb.onEscape);
	}
	cb.bindStatus?.(card, thread, owner, composer);
	if (collapsedRow) {
		// An unsent draft stays in its (hidden) composer and in the draft store; the line only shows it exists.
		const mark = collapsedRow.querySelector(".irc-collapsed-draft");
		const paint = () => mark?.classList.toggle("is-visible", drafts.some((d) => d.text.trim() !== ""));
		for (const d of drafts) owner.register(d.subscribe(paint));
		paint();
		applyCollapsed(card, cb.isCollapsed?.(thread) ?? false);
	}
	return card;
}

/** True when the user has text selected inside `el`: a drag to select text there must not toggle the card. */
function hasSelectionIn(el: HTMLElement): boolean {
	const selection = el.ownerDocument.getSelection?.();
	if (!selection || selection.isCollapsed || selection.toString() === "") return false;
	return (!!selection.anchorNode && el.contains(selection.anchorNode)) || (!!selection.focusNode && el.contains(selection.focusNode));
}

/**
 * Makes the card header collapse the card (WAI-ARIA APG accordion header: focusable, role="button",
 * aria-expanded, Enter and Space toggle). The chevron is only an indicator inside the header.
 */
function bindHeaderToggle(target: HTMLElement, card: HTMLElement, thread: ParsedComment[], cb: CardCallbacks, owner: Component, collapsedRow: HTMLElement): void {
	target.addClass("irc-header-toggle");
	target.setAttribute("role", "button");
	target.setAttribute("tabindex", "0");
	target.setAttribute("aria-expanded", "true");
	target.setAttribute("aria-label", "Collapse thread");
	target.setAttribute("title", "Collapse thread");
	setIcon(target.createSpan({ cls: "irc-header-chevron", attr: { "aria-hidden": "true" } }), "chevron-down");
	const collapse = () => {
		const focused = card.ownerDocument.activeElement === target;
		setCollapsedOf(card, thread, cb, true);
		if (focused) collapsedRow.focus({ preventScroll: true });
	};
	owner.registerDomEvent(target, "click", (event: MouseEvent) => {
		event.stopPropagation();
		if (hasSelectionIn(target)) return;
		collapse();
	});
	owner.registerDomEvent(target, "keydown", (event: KeyboardEvent) => {
		if (event.target !== target || (event.key !== "Enter" && event.key !== " ")) return;
		event.preventDefault();
		if (!event.repeat) collapse();
	});
}

/** The single line a collapsed card shows: avatar, first words, unsent-draft mark, reply count, chevron. Clicking it expands. */
function buildCollapsedRow(card: HTMLElement, thread: ParsedComment[], cb: CardCallbacks, owner: Component): HTMLElement {
	const root = thread[0];
	const row = card.createDiv({
		cls: "irc-collapsed-row",
		attr: { role: "button", tabindex: "0", "aria-label": "Expand thread", title: "Expand thread" },
	});
	if (root.author) appendAvatar(row, root.author, cb, owner);
	else setIcon(row.createSpan({ cls: "irc-collapsed-anon" }), "message-square");
	const text = row.createSpan({ cls: "irc-collapsed-text" });
	text.setText(collapsedSummary(root));
	if (!root.body.trim() && root.quote) text.addClass("irc-collapsed-quote");
	const draft = row.createSpan({ cls: "irc-collapsed-draft", attr: { "aria-label": "Unsent draft", title: "Unsent draft" } });
	setIcon(draft, "pencil");
	if (thread.length > 1) {
		const replies = thread.length - 1;
		const count = row.createSpan({ cls: "irc-collapsed-replies", attr: { "aria-label": replies === 1 ? "1 reply" : `${replies} replies`, title: replies === 1 ? "1 reply" : `${replies} replies` } });
		setIcon(count.createSpan(), "message-circle");
		count.createSpan().setText(String(replies));
	}
	setIcon(row.createSpan({ cls: "irc-collapsed-chevron" }), "chevron-down");
	const expand = () => {
		const focused = card.ownerDocument.activeElement === row;
		setCollapsedOf(card, thread, cb, false);
		if (focused) card.querySelector<HTMLElement>(".irc-header-toggle")?.focus({ preventScroll: true });
	};
	owner.registerDomEvent(row, "click", expand);
	owner.registerDomEvent(row, "keydown", (event: KeyboardEvent) => {
		if (event.key !== "Enter" && event.key !== " ") return;
		event.preventDefault();
		expand();
	});
	return row;
}

function setCollapsedOf(card: HTMLElement, thread: ParsedComment[], cb: CardCallbacks, collapsed: boolean): void {
	applyCollapsed(card, collapsed);
	cb.onToggleCollapse?.(thread, collapsed);
}

export function initials(name: string): string {
	const parts = name.trim().split(/\s+/);
	if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
	return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * A stable avatar colour derived from a name: the same name always maps to the
 * same hue, different names spread across the wheel. Mid lightness/saturation
 * keeps white initials readable in both light and dark themes.
 */
export function colorForName(name: string): string {
	let hash = 0;
	for (let i = 0; i < name.length; i++) {
		hash = (hash * 31 + name.charCodeAt(i)) | 0;
	}
	const hue = Math.abs(hash) % 360;
	return `hsl(${hue}, 60%, 45%)`;
}
