import { groupComments, parseComments, type ParsedComment } from "./parser.ts";

/** Collapsed threads per note path, each as a list of stable thread keys. Lives in data.json, never in the note. */
export type CollapsedThreads = Record<string, string[]>;

/** Notes without a path (unsaved) keep their state for the session only. */
const SESSION_PREFIX = "untitled:";
const SUMMARY_LIMIT = 120;

/** Only well-typed entries survive; empty lists and duplicates are dropped. */
export function normalizeCollapsed(raw: unknown): CollapsedThreads {
	const result: CollapsedThreads = {};
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return result;
	for (const [path, keys] of Object.entries(raw)) {
		if (!Array.isArray(keys)) continue;
		const clean = [...new Set(keys.filter((key): key is string => typeof key === "string" && key !== ""))];
		if (clean.length) result[path] = clean;
	}
	return result;
}

function hash(text: string): string {
	let value = 5381;
	for (let i = 0; i < text.length; i++) value = ((value * 33) ^ text.charCodeAt(i)) >>> 0;
	return value.toString(36);
}

/**
 * The stable key of a thread: the id of its first comment. Comments written by
 * older versions have no id; they fall back to a hash of their text, which holds
 * until the comment is edited (identical legacy comments in one note share it).
 */
export function threadKey(thread: ParsedComment[]): string {
	const root = thread[0];
	return root.id ?? `text:${hash(`${root.author ?? ""}\n${root.quote ?? ""}\n${root.body}`)}`;
}

/** The one line shown by a collapsed card: the first words of the comment, else of its quote. */
export function collapsedSummary(comment: ParsedComment, limit = SUMMARY_LIMIT): string {
	const text = (comment.body.trim() || comment.quote?.trim() || "").replace(/\s+/g, " ");
	if (!text) return "(Empty comment)";
	if (text.length <= limit) return text;
	const cut = text.slice(0, limit);
	const space = cut.lastIndexOf(" ");
	return `${(space > limit / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Keys of every thread in `text`, leaving out the ones `skip` rejects (e.g. a new comment still being typed). */
export function threadKeys(text: string, skip?: (thread: ParsedComment[]) => boolean): string[] {
	return groupComments(parseComments(text), text).filter((thread) => !skip?.(thread)).map(threadKey);
}

interface Host {
	/** The persisted record; re-read on every use because loading settings replaces it. */
	collapsed(): CollapsedThreads;
	save(): Promise<void>;
	/** Redraws the cards of every open note. */
	redraw(): void;
}

/**
 * Which threads are shown as a single line. Persists in the plugin data, keyed
 * by note path and thread key; it never touches the note's Markdown.
 */
export class CollapseState {
	private readonly session: CollapsedThreads = {};
	/** Last seen number of comments per thread, to expand a card when a reply arrives. */
	private readonly counts = new Map<string, number>();
	/** Last seen thread keys per note, to forget threads resolved or deleted meanwhile. */
	private readonly known = new Map<string, Set<string>>();

	private readonly host: Host;

	constructor(host: Host) {
		this.host = host;
	}

	private bucket(path: string): CollapsedThreads {
		return path.startsWith(SESSION_PREFIX) ? this.session : this.host.collapsed();
	}

	private persist(path: string): void {
		if (!path.startsWith(SESSION_PREFIX)) void this.host.save();
	}

	isCollapsed(path: string, thread: ParsedComment[]): boolean {
		return this.bucket(path)[path]?.includes(threadKey(thread)) ?? false;
	}

	/** Changes the state without redrawing (safe inside a draw). Returns whether anything changed. */
	apply(path: string, keys: string[], collapsed: boolean): boolean {
		const bucket = this.bucket(path);
		const current = bucket[path] ?? [];
		const next = collapsed ? [...new Set([...current, ...keys])] : current.filter((key) => !keys.includes(key));
		if (next.length === current.length && next.every((key, i) => key === current[i])) return false;
		if (next.length) bucket[path] = next;
		else delete bucket[path];
		this.persist(path);
		return true;
	}

	/** Collapses or expands threads and redraws every open card layer. */
	set(path: string, keys: string[], collapsed: boolean): void {
		if (this.apply(path, keys, collapsed)) this.host.redraw();
	}

	/** Expands every thread of a note, including any saved key that no longer matches a thread. */
	clear(path: string): void {
		const bucket = this.bucket(path);
		if (!(path in bucket)) return;
		delete bucket[path];
		this.persist(path);
		this.host.redraw();
	}

	/**
	 * Called on every draw of a note with its threads. A thread that gained a
	 * comment since the last draw (a reply, from this device or another) expands;
	 * with `forget`, threads that disappeared since the last draw are dropped from
	 * the saved state. Neither ever runs for a note's first draw in the session.
	 */
	observe(path: string, threads: ParsedComment[][], forget = false): void {
		const keys = new Set<string>();
		for (const thread of threads) {
			const key = threadKey(thread);
			keys.add(key);
			const id = JSON.stringify([path, key]);
			const before = this.counts.get(id);
			if (before !== undefined && thread.length > before) this.apply(path, [key], false);
			this.counts.set(id, thread.length);
		}
		const previous = this.known.get(path);
		this.known.set(path, keys);
		if (previous) for (const key of previous) if (!keys.has(key)) this.counts.delete(JSON.stringify([path, key]));
		if (forget && previous) {
			const gone = [...previous].filter((key) => !keys.has(key));
			if (gone.length) this.apply(path, gone, false);
		}
	}

	/** A note was renamed: its state follows it. */
	rename(from: string, to: string): void {
		const bucket = this.bucket(from);
		const keys = bucket[from];
		for (const [id, count] of [...this.counts]) {
			const [path, key] = JSON.parse(id) as [string, string];
			if (path === from) { this.counts.delete(id); this.counts.set(JSON.stringify([to, key]), count); }
		}
		const known = this.known.get(from);
		if (known) { this.known.delete(from); this.known.set(to, known); }
		if (!keys) return;
		delete bucket[from];
		bucket[to] = [...new Set([...(bucket[to] ?? []), ...keys])];
		this.persist(from);
	}

	/** A note was deleted: forget its state. */
	remove(path: string): void {
		this.known.delete(path);
		for (const id of [...this.counts.keys()]) if ((JSON.parse(id) as [string, string])[0] === path) this.counts.delete(id);
		const bucket = this.bucket(path);
		if (!(path in bucket)) return;
		delete bucket[path];
		this.persist(path);
	}
}
