import type { View, Workspace } from "obsidian";

/** The parts of a Markdown view this module needs, without a runtime Obsidian import. */
interface NoteView extends View {
	file?: { path: string } | null;
	getViewData(): string;
}

/**
 * The note's current text, as the Markdown view that shows `wrapper` holds it.
 *
 * Reading view only receives text from the post-processor, once per rendered
 * section. A section that changed while it was out of the scrolled area (or
 * while the note was changed from another pane, the editor or the disk) is not
 * attached when it renders, so the text it carries never reaches the cards and
 * the previous version stays on screen. The view's own data is always current,
 * the same text the editor parses. Null when no view owns `wrapper` for
 * `sourcePath` (hover previews, embeds), so the caller keeps the section text.
 */
export function liveNoteText(workspace: Pick<Workspace, "iterateAllLeaves"> | undefined, wrapper: HTMLElement, sourcePath: string): string | null {
	const found: { text: string | null } = { text: null };
	workspace?.iterateAllLeaves((leaf) => {
		const view = leaf.view as NoteView;
		if (found.text !== null || view.getViewType() !== "markdown" || view.file?.path !== sourcePath || !view.containerEl.contains(wrapper)) return;
		found.text = view.getViewData();
	});
	return found.text;
}
