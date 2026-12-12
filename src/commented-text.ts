import type { ParsedComment } from "./parser";

/** Class of the span (Reading view) or decoration (editor) that paints a quoted passage. */
export const COMMENTED_TEXT_CLASS = "irc-commented-text";

export interface TextRange { from: number; to: number }

/**
 * The prose a comment is about: the text that ends right where the comment
 * begins and equals its `{quote}`. A comment is inserted at the end of the
 * selection it quotes, so the marker (not the first occurrence of the text)
 * says which copy of a repeated phrase is meant. Whitespace between the quote
 * and the marker is skipped. Null for a reply, a comment without a quote, or a
 * quote that no longer matches the text before the comment (edited, or a
 * multi-line quote inside a quote block, list or callout).
 */
export function commentedRange(text: string, comment: Pick<ParsedComment, "from" | "quote">): TextRange | null {
	const quote = comment.quote;
	if (!quote) return null;
	let to = comment.from;
	while (to > 0 && /\s/.test(text[to - 1])) to--;
	const from = to - quote.length;
	if (from < 0 || text.slice(from, to) !== quote) return null;
	return { from, to };
}
