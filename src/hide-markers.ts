import { editorLivePreviewField } from "obsidian";
import { EditorState, Extension, RangeSetBuilder, StateField } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { parseComments } from "./parser";
import { createInlineAvatar } from "./inline-avatar";
import { commentKey } from "./marker-link";
import type { Gravatar } from "./gravatar";
import type InlineReviewCommentPlugin from "./main";

/**
 * The inline indicator for a comment thread: a small circular avatar showing
 * the first author's initials, or a filled dot when anonymous.
 */
class AvatarWidget extends WidgetType {
	private static readonly bindings = new WeakMap<HTMLElement, () => void>();

	constructor(private author: string | null, private gravatar: Gravatar, private key: string) {
		super();
	}

	eq(other: AvatarWidget): boolean {
		return other.author === this.author && other.key === this.key;
	}

	toDOM(view: EditorView): HTMLElement {
		const avatar = createInlineAvatar(view.dom.ownerDocument, this.author, this.key);
		if (this.gravatar) AvatarWidget.bindings.set(avatar, this.gravatar.bind(avatar, this.author));
		return avatar;
	}

	destroy(avatar: HTMLElement): void {
		AvatarWidget.bindings.get(avatar)?.();
		AvatarWidget.bindings.delete(avatar);
	}

	ignoreEvent(): boolean {
		return false;
	}
}

/**
 * Editor extension that marks each comment with its author's avatar and, in
 * Live Preview, collapses the comment to just that avatar (revealing the raw
 * `%% %%` when the cursor is inside the comment, so editing still works). In
 * Source mode the text stays and the avatar is a prefix.
 *
 * Provided as a StateField (not a ViewPlugin) because collapsing a block /
 * multi-line comment produces a replace decoration that spans a line break,
 * which CodeMirror only permits from a state field.
 */
export function createHideMarkersExtension(plugin: InlineReviewCommentPlugin): Extension {
	const build = (state: EditorState): DecorationSet => {
		const builder = new RangeSetBuilder<Decoration>();
		if (!plugin.settings.enabled) return builder.finish();

		const livePreview = state.field(editorLivePreviewField, false) ?? false;
		const sel = state.selection;
		const text = state.doc.toString();

		for (const c of parseComments(text)) {
			const underCursor = sel.ranges.some((r) => r.empty ? r.from >= c.from && r.from < c.to : r.from < c.to && r.to > c.from);
			const hide = livePreview && plugin.settings.hideCommentMarkers && !underCursor;

			if (hide) {
				// Collapse the comment to just its author avatar; moving the cursor
				// onto it reveals the raw `%% %%` again.
				builder.add(
					c.from,
					c.to,
					Decoration.replace({ widget: new AvatarWidget(c.author, plugin.gravatar, commentKey(c)) })
				);
			} else {
				// Keep the text; prefix the comment with the author avatar.
				builder.add(
					c.from,
					c.from,
					Decoration.widget({ widget: new AvatarWidget(c.author, plugin.gravatar, commentKey(c)), side: -1 })
				);
			}
		}

		return builder.finish();
	};

	return StateField.define<DecorationSet>({
		create: (state) => build(state),
		// Rebuild on every transaction — this covers edits, selection moves
		// (reveal-on-cursor), and the empty transaction refreshAll() dispatches
		// on a settings change. Scrolling needs no rebuild: decorations span the
		// whole document, not just the viewport.
		update: (_value, tr) => build(tr.state),
		provide: (f) => EditorView.decorations.from(f),
	});
}
