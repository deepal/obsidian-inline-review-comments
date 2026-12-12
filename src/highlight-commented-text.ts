import { EditorState, Extension, StateField } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView } from "@codemirror/view";
import { parseComments } from "./parser";
import { COMMENTED_TEXT_CLASS, commentedRange } from "./commented-text";
import type InlineReviewCommentPlugin from "./main";

const mark = Decoration.mark({ class: COMMENTED_TEXT_CLASS });

/**
 * Paints the quoted passage of every comment while the comment exists. It is a
 * decoration only: the note text is never changed, and resolving or deleting
 * the thread removes the comment and with it the highlight.
 */
export function createHighlightCommentedTextExtension(plugin: InlineReviewCommentPlugin): Extension {
	const build = (state: EditorState): DecorationSet => {
		if (!plugin.settings.enabled || !plugin.settings.highlightCommentedText) return Decoration.none;
		const text = state.doc.toString();
		const ranges = [];
		for (const comment of parseComments(text)) {
			const range = commentedRange(text, comment);
			if (range) ranges.push(mark.range(range.from, range.to));
		}
		return Decoration.set(ranges, true);
	};

	return StateField.define<{ version: number; decorations: DecorationSet }>({
		create: (state) => ({ version: plugin.settingsVersion, decorations: build(state) }),
		// Rebuild on edits and on a settings change (refreshAll bumps the version
		// and dispatches an empty transaction); selection moves need nothing.
		update: (value, tr) => tr.docChanged || value.version !== plugin.settingsVersion
			? { version: plugin.settingsVersion, decorations: build(tr.state) }
			: value,
		provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
	});
}
