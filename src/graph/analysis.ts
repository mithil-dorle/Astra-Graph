/**
 * Graph analytics and vault editing helpers:
 * - Brandes betweenness centrality & heatmap gradients
 * - Unlinked mention scanning ("suggested bridges")
 * - Safe vault note linking, tagging, and creation via Obsidian Vault API
 */
import { App, TFile, normalizePath } from 'obsidian';
import { GraphEdge, GraphNode } from '../types';
import { mixColors } from './themes';

/**
 * Brandes' unweighted betweenness centrality (normalized 0..1)
 * to highlight bridge notes connecting otherwise separate clusters.
 */
export function computeBetweennessCentrality(
	nodes: GraphNode[],
	edges: GraphEdge[],
): Map<string, number> {
	const result = new Map<string, number>();
	if (nodes.length === 0) return result;

	const adj = new Map<string, string[]>();
	for (const n of nodes) {
		result.set(n.id, 0);
		adj.set(n.id, []);
	}

	for (const e of edges) {
		if (e.kind === 'suggested') continue;
		adj.get(e.sourceId)?.push(e.targetId);
		adj.get(e.targetId)?.push(e.sourceId);
	}

	// Cap sampled roots on huge vaults to keep rebuilds instant
	const sampleNodes = nodes.length > 260 ? nodes.slice(0, 260) : nodes;

	for (const s of sampleNodes) {
		const stack: string[] = [];
		const pred = new Map<string, string[]>();
		const sigma = new Map<string, number>();
		const dist = new Map<string, number>();

		for (const v of nodes) {
			pred.set(v.id, []);
			sigma.set(v.id, 0);
			dist.set(v.id, -1);
		}
		sigma.set(s.id, 1);
		dist.set(s.id, 0);

		const queue: string[] = [s.id];
		let head = 0;
		while (head < queue.length) {
			const v = queue[head++];
			if (!v) break;
			stack.push(v);
			const dv = dist.get(v) ?? 0;
			const neighbors = adj.get(v) ?? [];
			for (const w of neighbors) {
				const dw = dist.get(w) ?? -1;
				if (dw < 0) {
					queue.push(w);
					dist.set(w, dv + 1);
				}
				if ((dist.get(w) ?? -1) === dv + 1) {
					sigma.set(w, (sigma.get(w) ?? 0) + (sigma.get(v) ?? 0));
					pred.get(w)?.push(v);
				}
			}
		}

		const delta = new Map<string, number>();
		for (const v of nodes) delta.set(v.id, 0);

		while (stack.length > 0) {
			const w = stack.pop();
			if (!w) break;
			const sw = sigma.get(w) || 1;
			const dw = delta.get(w) ?? 0;
			for (const v of pred.get(w) ?? []) {
				const sv = sigma.get(v) ?? 0;
				delta.set(v, (delta.get(v) ?? 0) + (sv / sw) * (1 + dw));
			}
			if (w !== s.id) {
				result.set(w, (result.get(w) ?? 0) + dw);
			}
		}
	}

	let maxVal = 0;
	for (const val of result.values()) {
		if (val > maxVal) maxVal = val;
	}
	if (maxVal > 0) {
		for (const [id, val] of result.entries()) {
			result.set(id, val / maxVal);
		}
	}
	return result;
}

/** Maps a normalized [0, 1] metric to a thermal cyan/amber/white (or dark-on-light) heatmap color. */
export function computeHeatmapColor(t: number, isLight: boolean): string {
	const k = Math.max(0, Math.min(1, t));
	if (isLight) {
		if (k < 0.5) return mixColors('#64748b', '#0284c7', k * 2);
		return mixColors('#0284c7', '#e11d48', (k - 0.5) * 2);
	}
	if (k < 0.35) return mixColors('#334155', '#38bdf8', k / 0.35);
	if (k < 0.72) return mixColors('#38bdf8', '#f59e0b', (k - 0.35) / 0.37);
	return mixColors('#f59e0b', '#fef08a', (k - 0.72) / 0.28);
}

/** Represents a potential link where source mentions target's title without a wikilink. */
export interface SuggestedMention {
	sourceId: string;
	targetId: string;
}

/** Scans cached note text for unlinked mentions of other notes' titles (capped for responsiveness). */
export async function detectUnlinkedMentions(
	app: App,
	nodes: GraphNode[],
	edges: GraphEdge[],
): Promise<SuggestedMention[]> {
	const noteNodes = nodes.filter((n) => n.kind === 'note' && n.file && n.label.length >= 3);
	if (noteNodes.length < 2) return [];

	const linkedPairs = new Set<string>();
	for (const e of edges) {
		linkedPairs.add(`${e.sourceId}->${e.targetId}`);
		linkedPairs.add(`${e.targetId}->${e.sourceId}`);
	}

	const suggestions: SuggestedMention[] = [];
	const cappedSources = noteNodes.slice(0, 120);

	for (const src of cappedSources) {
		if (!src.file) continue;
		let content = '';
		try {
			content = await app.vault.cachedRead(src.file);
		} catch {
			continue;
		}
		const lower = content
			.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
			.replace(/\[\[[^\]]+\]\]/g, '')
			.toLowerCase();

		for (const dst of noteNodes) {
			if (dst.id === src.id) continue;
			if (linkedPairs.has(`${src.id}->${dst.id}`)) continue;
			const needle = dst.label.toLowerCase();
			if (lower.includes(needle)) {
				suggestions.push({ sourceId: src.id, targetId: dst.id });
				linkedPairs.add(`${src.id}->${dst.id}`);
				if (suggestions.length >= 60) return suggestions;
			}
		}
	}

	return suggestions;
}

/** Appends a [[wikilink]] to targetTitle at the end of sourceFile if not already present. */
export async function linkNotesInVault(
	app: App,
	sourceFile: TFile,
	targetTitle: string,
): Promise<void> {
	const wikilink = `[[${targetTitle}]]`;
	await app.vault.process(sourceFile, (content) => {
		if (content.includes(wikilink)) return content;
		const sep = content.endsWith('\n') || content.length === 0 ? '' : '\n';
		return `${content}${sep}\n${wikilink}\n`;
	});
}

/** Appends a #tag to file if it is not already tagged with it. */
export async function addTagToNoteInVault(
	app: App,
	file: TFile,
	rawTag: string,
): Promise<void> {
	const tag = rawTag.startsWith('#') ? rawTag : `#${rawTag}`;
	await app.vault.process(file, (content) => {
		if (content.toLowerCase().includes(tag.toLowerCase())) return content;
		const sep = content.endsWith('\n') || content.length === 0 ? '' : '\n';
		return `${content}${sep}\n${tag}\n`;
	});
}

/** Creates a uniquely named markdown note inside folder, optionally seeded with a #tag. */
export async function createNoteInVault(
	app: App,
	baseName: string,
	folder: string,
	tag: string | null,
): Promise<TFile> {
	let candidate = baseName.trim() || 'Untitled note';
	const prefix = folder ? `${folder}/` : '';
	let path = normalizePath(`${prefix}${candidate}.md`);
	let counter = 1;
	while (app.vault.getAbstractFileByPath(path) !== null) {
		counter += 1;
		path = normalizePath(`${prefix}${candidate} ${counter}.md`);
	}
	const initialBody = tag ? `${tag.startsWith('#') ? tag : `#${tag}`}\n\n# ${candidate}\n` : `# ${candidate}\n`;
	return app.vault.create(path, initialBody);
}
