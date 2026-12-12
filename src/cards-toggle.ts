import { Component, MarkdownView, setIcon, setTooltip } from "obsidian";
import type InlineReviewCommentPlugin from "./main";

export const TOGGLE_ACTION_CLASS = "irc-toggle-cards-action";

/**
 * Puts a show/hide button for the comment cards in the header of every
 * Markdown view, in all editing modes and on mobile. The icon and tooltip
 * follow the saved `cardsHidden` setting; `sync()` also adds the button to
 * views opened later and never adds a second one to the same view.
 */
export class CardsToggleActions extends Component {
	private readonly actions = new Map<MarkdownView, HTMLElement>();

	constructor(private readonly plugin: InlineReviewCommentPlugin) { super(); }

	onload(): void {
		const { workspace } = this.plugin.app;
		this.registerEvent(workspace.on("layout-change", this.sync));
		this.registerEvent(workspace.on("active-leaf-change", this.sync));
		this.registerEvent(workspace.on("file-open", this.sync));
		workspace.onLayoutReady(this.sync);
	}

	onunload(): void {
		for (const el of this.actions.values()) el.remove();
		this.actions.clear();
	}

	/** Adds the button to new views, drops it for closed ones and refreshes the icon of all. */
	sync = (): void => {
		const open = new Set<MarkdownView>();
		this.plugin.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView) open.add(leaf.view);
		});
		for (const [view, el] of this.actions) {
			if (open.has(view)) continue;
			el.remove();
			this.actions.delete(view);
		}
		const hidden = this.plugin.settings.cardsHidden;
		for (const view of open) {
			let el = this.actions.get(view);
			if (!el) {
				// A button left by an earlier instance of the plugin must not stay beside ours.
				view.containerEl.querySelectorAll(`.${TOGGLE_ACTION_CLASS}`).forEach((stale) => stale.remove());
				el = view.addAction("message-square", "Toggle comment cards", () => {
					void this.plugin.setCardsHidden(!this.plugin.settings.cardsHidden);
				});
				el.classList.add(TOGGLE_ACTION_CLASS);
				this.actions.set(view, el);
			}
			setIcon(el, hidden ? "message-square-off" : "message-square");
			setTooltip(el, hidden ? "Show comment cards" : "Hide comment cards");
		}
	};
}
