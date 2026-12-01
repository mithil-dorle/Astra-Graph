/**
 * Vault graph builder and pathfinding utilities.
 * Converts Obsidian's vault markdown files, metadataCache links, frontmatter links,
 * and tags into filtered 2D/3D graph nodes, edges, clusters, and heatmaps.
 */
import { App, getAllTags } from 'obsidian';
import {
	LumenGraphSettings,
	ClusterInfo,
	ColorGroupRule,
	EdgeKind,
	GraphData,
	GraphEdge,
	GraphNode,
	GraphViewFilterState,
	ThemePalette,
} from '../types';
import {
	SuggestedMention,
	computeBetweennessCentrality,
	computeHeatmapColor,
} from './analysis';
import { getClusterColor, hashString } from './themes';

interface RawEdge {
	sourceId: string;
	targetId: string;
	kind: EdgeKind;
	weight: number;
}

function normalizeTag(raw: string): string {
	const trimmed = raw.trim();
	return trimmed.startsWith('#') ? trimmed.toLowerCase() : `#${trimmed.toLowerCase()}`;
}

function matchesRule(node: GraphNode, ruleQuery: string): boolean {
	const q = ruleQuery.trim().toLowerCase();
	if (!q) return false;
	if (q.startsWith('#')) {
		return node.tags.some((t) => t === q || t.startsWith(`${q}/`));
	}
	if (q.startsWith('path:')) {
		const sub = q.slice(5).trim();
		return sub.length > 0 && node.path.toLowerCase().includes(sub);
	}
	return node.label.toLowerCase().includes(q) || node.path.toLowerCase().includes(q);
}

function resolveColorFromRules(
	node: GraphNode,
	rules: ColorGroupRule[],
): string | null {
	for (const rule of rules) {
		if (!rule.enabled) continue;
		if (matchesRule(node, rule.query)) {
			return rule.color;
		}
	}
	return null;
}

function nodeMatchesSearch(node: GraphNode, query: string): boolean {
	const trimmed = query.trim().toLowerCase();
	if (!trimmed) return true;

	const tokens = trimmed.split(/\s+/).filter(Boolean);
	for (const token of tokens) {
		if (token.startsWith('-#')) {
			const excludedTag = token.slice(1);
			if (node.tags.some((t) => t === excludedTag || t.startsWith(`${excludedTag}/`))) {
				return false;
			}
		} else if (token.startsWith('-path:')) {
			const excludedPath = token.slice(6);
			if (excludedPath && node.path.toLowerCase().includes(excludedPath)) {
				return false;
			}
		} else if (token.startsWith('-')) {
			const excluded = token.slice(1);
			if (
				excluded &&
				(node.label.toLowerCase().includes(excluded) ||
					node.path.toLowerCase().includes(excluded))
			) {
				return false;
			}
		} else if (token.startsWith('#')) {
			if (!node.tags.some((t) => t === token || t.startsWith(`${token}/`))) {
				return false;
			}
		} else if (token.startsWith('path:')) {
			const p = token.slice(5);
			if (!node.path.toLowerCase().includes(p)) {
				return false;
			}
		} else {
			const hit =
				node.label.toLowerCase().includes(token) ||
				node.path.toLowerCase().includes(token) ||
				node.tags.some((t) => t.includes(token));
			if (!hit) return false;
		}
	}
	return true;
}

function initialPosition(
	id: string,
	clusterTag: string | null,
	previous: GraphNode | undefined,
	is3d: boolean,
): { x: number; y: number; z: number; vx: number; vy: number; vz: number; pinned: boolean } {
	if (previous) {
		return {
			x: previous.x,
			y: previous.y,
			z: previous.z,
			vx: previous.vx,
			vy: previous.vy,
			vz: previous.vz,
			pinned: previous.pinned,
		};
	}

	const h1 = hashString(id);
	const h2 = hashString(`${id}:z`);
	const angle = ((h1 % 3600) / 3600) * Math.PI * 2;
	const dist = 60 + (h1 % 220);

	// Seed clustered notes near a shared angular sector for faster, prettier settling
	let cx = 0;
	let cy = 0;
	let cz = 0;
	if (clusterTag) {
		const ch = hashString(clusterTag);
		const ca = ((ch % 3600) / 3600) * Math.PI * 2;
		cx = Math.cos(ca) * 140;
		cy = Math.sin(ca) * 140;
		cz = is3d ? (((ch >>> 8) % 200) - 100) : 0;
	}

	return {
		x: cx + Math.cos(angle) * dist * 0.55,
		y: cy + Math.sin(angle) * dist * 0.55,
		z: is3d ? cz + (((h2 % 200) - 100) * 0.8) : 0,
		vx: 0,
		vy: 0,
		vz: 0,
		pinned: false,
	};
}

/**
 * Builds the filtered GraphData snapshot from the Obsidian vault and metadata cache,
 * preserving existing node positions and velocities across live edits.
 */
export function buildGraphData(
	app: App,
	settings: LumenGraphSettings,
	filter: GraphViewFilterState,
	theme: ThemePalette,
	is3d: boolean,
	previousNodes?: Map<string, GraphNode>,
	suggestedMentions: SuggestedMention[] = [],
): GraphData {
	const files = app.vault.getMarkdownFiles();
	const activeFile = app.workspace.getActiveFile();
	const activeFilePath = activeFile ? activeFile.path : null;

	const allNodes = new Map<string, GraphNode>();
	const rawEdges: RawEdge[] = [];
	const tagFrequency = new Map<string, number>();

	// 1. Collect all markdown notes and tags
	const fileTagsMap = new Map<string, string[]>();
	for (const file of files) {
		const cache = app.metadataCache.getFileCache(file);
		const rawTags = cache ? getAllTags(cache) : null;
		const normalized: string[] = [];
		if (rawTags) {
			const seen = new Set<string>();
			for (const t of rawTags) {
				const nt = normalizeTag(t);
				if (!seen.has(nt)) {
					seen.add(nt);
					normalized.push(nt);
					tagFrequency.set(nt, (tagFrequency.get(nt) ?? 0) + 1);
				}
			}
		}
		fileTagsMap.set(file.path, normalized);
	}

	for (const file of files) {
		const tags = fileTagsMap.get(file.path) ?? [];
		// Primary tag = most popular tag on this note (gives cohesive super-clusters)
		let primaryTag: string | null = null;
		let bestFreq = -1;
		for (const tag of tags) {
			const freq = tagFrequency.get(tag) ?? 0;
			if (freq > bestFreq) {
				bestFreq = freq;
				primaryTag = tag;
			}
		}

		const prev = previousNodes?.get(file.path);
		const pos = initialPosition(file.path, primaryTag, prev, is3d);
		const folder = file.parent?.path && file.parent.path !== '/' ? file.parent.path : '';

		const cache = app.metadataCache.getFileCache(file);
		const fmType =
			typeof cache?.frontmatter?.type === 'string'
				? cache.frontmatter.type.toLowerCase()
				: '';
		const isDaily =
			fmType === 'daily' ||
			fmType === 'journal' ||
			/^\d{4}-\d{2}-\d{2}/.test(file.basename) ||
			folder.toLowerCase().includes('daily');
		const isHubType =
			fmType === 'moc' ||
			fmType === 'index' ||
			fmType === 'hub' ||
			tags.some((t) => t === '#moc' || t === '#index' || t === '#main');

		const node: GraphNode = {
			id: file.path,
			label: file.basename,
			path: file.path,
			folder,
			kind: 'note',
			shape: isHubType ? 'hex' : isDaily ? 'ring' : 'orb',
			file,
			ctime: file.stat.ctime,
			mtime: file.stat.mtime,
			size: file.stat.size,
			centrality: 0,
			tags,
			primaryTag,
			clusterId: primaryTag,
			color: theme.nodeDefault,
			degree: 0,
			inDegree: 0,
			outDegree: 0,
			radius: 5,
			x: pos.x,
			y: pos.y,
			z: pos.z,
			vx: pos.vx,
			vy: pos.vy,
			vz: pos.vz,
			pinned: pos.pinned,
			isActive: activeFilePath === file.path,
			matchesSearch: true,
		};

		const ruleColor = resolveColorFromRules(node, settings.colorGroups);
		if (ruleColor) {
			node.color = ruleColor;
		} else if (settings.clusterByTags && primaryTag) {
			node.color = getClusterColor(primaryTag, theme);
		} else if (node.isActive) {
			node.color = theme.nodeActive;
		}

		allNodes.set(node.id, node);
	}

	// 2. Collect resolved & typed frontmatter links
	const frontmatterTargetsBySource = new Map<string, Set<string>>();
	for (const file of files) {
		const cache = app.metadataCache.getFileCache(file);
		if (cache?.frontmatterLinks && cache.frontmatterLinks.length > 0) {
			const fmSet = new Set<string>();
			for (const fmLink of cache.frontmatterLinks) {
				const dest = app.metadataCache.getFirstLinkpathDest(fmLink.link, file.path);
				if (dest && dest.path !== file.path) {
					fmSet.add(dest.path);
				}
			}
			if (fmSet.size > 0) {
				frontmatterTargetsBySource.set(file.path, fmSet);
			}
		}
	}

	const resolved = app.metadataCache.resolvedLinks;
	for (const [sourcePath, targets] of Object.entries(resolved)) {
		if (!allNodes.has(sourcePath)) continue;
		const fmTargets = frontmatterTargetsBySource.get(sourcePath);
		for (const [targetPath, count] of Object.entries(targets)) {
			if (!allNodes.has(targetPath) || sourcePath === targetPath) continue;
			const isFrontmatter = fmTargets?.has(targetPath) ?? false;
			rawEdges.push({
				sourceId: sourcePath,
				targetId: targetPath,
				kind: isFrontmatter ? 'frontmatter' : 'resolved',
				weight: Math.max(1, count),
			});
		}
	}

	// 3. Collect unresolved (phantom/ghost) links if enabled
	if (filter.showUnresolved) {
		const unresolved = app.metadataCache.unresolvedLinks;
		for (const [sourcePath, targets] of Object.entries(unresolved)) {
			if (!allNodes.has(sourcePath)) continue;
			for (const [targetName, count] of Object.entries(targets)) {
				const ghostId = `unresolved:${targetName}`;
				if (!allNodes.has(ghostId)) {
					const prev = previousNodes?.get(ghostId);
					const pos = initialPosition(ghostId, null, prev, is3d);
					const cleanLabel = targetName.split('/').pop()?.replace(/\.md$/i, '') || targetName;
					allNodes.set(ghostId, {
						id: ghostId,
						label: cleanLabel,
						path: targetName,
						folder: '',
						kind: 'unresolved',
						shape: 'orb',
						file: null,
						ctime: 0,
						mtime: 0,
						size: 0,
						centrality: 0,
						tags: [],
						primaryTag: null,
						clusterId: null,
						color: theme.nodeUnresolved,
						degree: 0,
						inDegree: 0,
						outDegree: 0,
						radius: 4,
						x: pos.x,
						y: pos.y,
						z: pos.z,
						vx: pos.vx,
						vy: pos.vy,
						vz: pos.vz,
						pinned: pos.pinned,
						isActive: false,
						matchesSearch: true,
					});
				}
				rawEdges.push({
					sourceId: sourcePath,
					targetId: ghostId,
					kind: 'unresolved',
					weight: Math.max(1, count),
				});
			}
		}
	}

	// 4. Optional #tag hub nodes
	if (filter.showTagNodes) {
		for (const [filePath, tags] of fileTagsMap.entries()) {
			if (!allNodes.has(filePath)) continue;
			for (const tag of tags) {
				const tagId = `tag:${tag}`;
				if (!allNodes.has(tagId)) {
					const prev = previousNodes?.get(tagId);
					const pos = initialPosition(tagId, tag, prev, is3d);
					allNodes.set(tagId, {
						id: tagId,
						label: tag,
						path: tag,
						folder: 'Tags',
						kind: 'tag',
						shape: 'diamond',
						file: null,
						ctime: 0,
						mtime: 0,
						size: 0,
						centrality: 0,
						tags: [tag],
						primaryTag: tag,
						clusterId: tag,
						color: getClusterColor(tag, theme),
						degree: 0,
						inDegree: 0,
						outDegree: 0,
						radius: 6,
						x: pos.x,
						y: pos.y,
						z: pos.z,
						vx: pos.vx,
						vy: pos.vy,
						vz: pos.vz,
						pinned: pos.pinned,
						isActive: false,
						matchesSearch: true,
					});
				}
				rawEdges.push({
					sourceId: filePath,
					targetId: tagId,
					kind: 'tag',
					weight: 1,
				});
			}
		}
	}

	// 5. Local Graph BFS filtering
	let allowedIds: Set<string> | null = null;
	if (filter.scope === 'local') {
		const anchor =
			(filter.localAnchorPath && allNodes.has(filter.localAnchorPath)
				? filter.localAnchorPath
				: null) ??
			(activeFilePath && allNodes.has(activeFilePath) ? activeFilePath : null);

		if (anchor) {
			allowedIds = new Set<string>([anchor]);
			const adj = new Map<string, string[]>();
			for (const e of rawEdges) {
				let listA = adj.get(e.sourceId);
				if (!listA) {
					listA = [];
					adj.set(e.sourceId, listA);
				}
				listA.push(e.targetId);

				let listB = adj.get(e.targetId);
				if (!listB) {
					listB = [];
					adj.set(e.targetId, listB);
				}
				listB.push(e.sourceId);
			}

			let frontier = [anchor];
			const depthLimit = Math.max(1, Math.min(4, filter.localDepth));
			for (let depth = 0; depth < depthLimit; depth++) {
				const nextFrontier: string[] = [];
				for (const id of frontier) {
					const neighbors = adj.get(id);
					if (!neighbors) continue;
					for (const nb of neighbors) {
						if (!allowedIds.has(nb)) {
							allowedIds.add(nb);
							nextFrontier.push(nb);
						}
					}
				}
				frontier = nextFrontier;
				if (frontier.length === 0) break;
			}
		}
	}

	// 6. Search, timeline replay & active tag chip filter
	const visibleNodes = new Map<string, GraphNode>();
	for (const [id, node] of allNodes.entries()) {
		if (allowedIds && !allowedIds.has(id)) continue;

		if (
			filter.timelineCutoff !== null &&
			node.kind === 'note' &&
			node.ctime > filter.timelineCutoff
		) {
			continue;
		}

		if (filter.activeTagFilter) {
			const tf = filter.activeTagFilter;
			const hasTag = node.tags.some((t) => t === tf || t.startsWith(`${tf}/`));
			if (!hasTag && node.id !== `tag:${tf}`) continue;
		}

		if (filter.searchQuery.trim().length > 0) {
			if (!nodeMatchesSearch(node, filter.searchQuery)) continue;
		}

		visibleNodes.set(id, node);
	}

	// 7. Filter edges and compute degrees
	const visibleRawEdges: RawEdge[] = [];
	const directedKeys = new Set<string>();

	for (const e of rawEdges) {
		const src = visibleNodes.get(e.sourceId);
		const dst = visibleNodes.get(e.targetId);
		if (!src || !dst) continue;
		visibleRawEdges.push(e);
		directedKeys.add(`${e.sourceId}->${e.targetId}`);
		src.outDegree += 1;
		src.degree += 1;
		dst.inDegree += 1;
		dst.degree += 1;
	}

	// 8. Remove orphans if toggled off (keep local anchor or active note)
	if (!filter.showOrphans) {
		for (const [id, node] of visibleNodes.entries()) {
			if (node.degree === 0 && !node.isActive && id !== filter.localAnchorPath) {
				visibleNodes.delete(id);
			}
		}
	}

	// 9. Finalize node radii, edge objects, and heatmap color modes
	const nodes = Array.from(visibleNodes.values());
	let maxSize = 1;
	for (const node of nodes) {
		if (node.size > maxSize) maxSize = node.size;
	}

	for (const node of nodes) {
		const degBoost = Math.min(9, Math.sqrt(node.degree) * 2.15);
		const lengthBoost =
			settings.colorMode === 'length' && node.kind === 'note'
				? Math.sqrt(node.size / maxSize) * 6.5
				: 0;
		const base = node.kind === 'tag' ? 5.5 : node.kind === 'unresolved' ? 3.5 : 4.2;
		node.radius = (base + degBoost + lengthBoost) * settings.nodeSizeScale;
		if (node.kind === 'note' && node.shape === 'orb' && node.degree >= 5) {
			node.shape = 'hex';
		}
	}

	const edges: GraphEdge[] = [];
	for (const e of visibleRawEdges) {
		const source = visibleNodes.get(e.sourceId);
		const target = visibleNodes.get(e.targetId);
		if (!source || !target) continue;

		const reverseKey = `${e.targetId}->${e.sourceId}`;
		const bidirectional = directedKeys.has(reverseKey);
		const curveOffset = bidirectional
			? e.sourceId < e.targetId
				? 1
				: -1
			: ((hashString(`${e.sourceId}:${e.targetId}`) % 2) === 0 ? 0.35 : -0.35);

		edges.push({
			id: `${e.sourceId}->${e.targetId}:${e.kind}`,
			sourceId: e.sourceId,
			targetId: e.targetId,
			source,
			target,
			kind: e.kind,
			weight: e.weight,
			curveOffset,
			phase: (hashString(`${e.sourceId}->${e.targetId}`) % 1000) / 1000,
			bidirectional,
		});
	}

	// Add optional unlinked mention suggestions (do not inflate node degree)
	if (settings.showUnlinkedMentions && suggestedMentions.length > 0) {
		for (const m of suggestedMentions) {
			const source = visibleNodes.get(m.sourceId);
			const target = visibleNodes.get(m.targetId);
			if (!source || !target) continue;
			edges.push({
				id: `${m.sourceId}->${m.targetId}:suggested`,
				sourceId: m.sourceId,
				targetId: m.targetId,
				source,
				target,
				kind: 'suggested',
				weight: 1,
				curveOffset: 0.45,
				phase: (hashString(`${m.sourceId}->${m.targetId}:s`) % 1000) / 1000,
				bidirectional: false,
			});
		}
	}

	// Apply heatmap color modes (Recency / Centrality / Length)
	if (settings.colorMode === 'centrality') {
		const centMap = computeBetweennessCentrality(nodes, edges);
		for (const node of nodes) {
			const c = centMap.get(node.id) ?? 0;
			node.centrality = c;
			if (node.kind === 'note') {
				node.color = computeHeatmapColor(Math.pow(c, 0.65), theme.isLight);
				node.radius += c * 3.5 * settings.nodeSizeScale;
			}
		}
	} else if (settings.colorMode === 'recency') {
		let minM = Infinity;
		let maxM = -Infinity;
		for (const node of nodes) {
			if (node.kind !== 'note' || node.mtime <= 0) continue;
			if (node.mtime < minM) minM = node.mtime;
			if (node.mtime > maxM) maxM = node.mtime;
		}
		const spanM = Math.max(1, maxM - minM);
		for (const node of nodes) {
			if (node.kind === 'note' && node.mtime > 0) {
				const t = maxM === minM ? 0.85 : (node.mtime - minM) / spanM;
				node.color = computeHeatmapColor(t, theme.isLight);
			}
		}
	} else if (settings.colorMode === 'length') {
		for (const node of nodes) {
			if (node.kind === 'note') {
				const t = Math.sqrt(node.size / maxSize);
				node.color = computeHeatmapColor(t, theme.isLight);
			}
		}
	}

	// 10. Compute cluster metadata
	const clusterBuckets = new Map<string, GraphNode[]>();
	for (const node of nodes) {
		if (node.kind === 'note' && node.primaryTag) {
			let arr = clusterBuckets.get(node.primaryTag);
			if (!arr) {
				arr = [];
				clusterBuckets.set(node.primaryTag, arr);
			}
			arr.push(node);
		}
	}

	const clusters: ClusterInfo[] = [];
	for (const [tag, members] of clusterBuckets.entries()) {
		let cx = 0;
		let cy = 0;
		let cz = 0;
		for (const m of members) {
			cx += m.x;
			cy += m.y;
			cz += m.z;
		}
		const n = Math.max(1, members.length);
		cx /= n;
		cy /= n;
		cz /= n;

		let maxR = 40;
		for (const m of members) {
			const d = Math.hypot(m.x - cx, m.y - cy, is3d ? m.z - cz : 0) + m.radius + 26;
			if (d > maxR) maxR = d;
		}

		clusters.push({
			id: tag,
			tag,
			color: getClusterColor(tag, theme),
			nodeIds: members.map((m) => m.id),
			cx,
			cy,
			cz,
			radius: maxR,
		});
	}

	clusters.sort((a, b) => b.nodeIds.length - a.nodeIds.length);

	return {
		nodes,
		edges,
		nodeMap: visibleNodes,
		clusters,
		activeFilePath,
	};
}

export interface ShortestPathResult {
	nodeIds: Set<string>;
	edgeIds: Set<string>;
	hopCount: number;
}

/** Finds the shortest undirected link path between two nodes via breadth-first search. */
export function findShortestPath(
	data: GraphData,
	startId: string,
	endId: string,
): ShortestPathResult | null {
	if (startId === endId || !data.nodeMap.has(startId) || !data.nodeMap.has(endId)) {
		return null;
	}

	const adj = new Map<string, Array<{ neighborId: string; edgeId: string }>>();
	for (const edge of data.edges) {
		let listA = adj.get(edge.sourceId);
		if (!listA) {
			listA = [];
			adj.set(edge.sourceId, listA);
		}
		listA.push({ neighborId: edge.targetId, edgeId: edge.id });

		let listB = adj.get(edge.targetId);
		if (!listB) {
			listB = [];
			adj.set(edge.targetId, listB);
		}
		listB.push({ neighborId: edge.sourceId, edgeId: edge.id });
	}

	const queue: string[] = [startId];
	const visited = new Set<string>([startId]);
	const parent = new Map<string, { prevId: string; edgeId: string }>();

	let found = false;
	let head = 0;
	while (head < queue.length) {
		const curr = queue[head++];
		if (!curr) break;
		if (curr === endId) {
			found = true;
			break;
		}
		const neighbors = adj.get(curr);
		if (!neighbors) continue;
		for (const nb of neighbors) {
			if (!visited.has(nb.neighborId)) {
				visited.add(nb.neighborId);
				parent.set(nb.neighborId, { prevId: curr, edgeId: nb.edgeId });
				queue.push(nb.neighborId);
			}
		}
	}

	if (!found) return null;

	const nodeIds = new Set<string>([endId]);
	const edgeIds = new Set<string>();
	let cursor = endId;
	let hops = 0;
	while (cursor !== startId) {
		const step = parent.get(cursor);
		if (!step) break;
		nodeIds.add(step.prevId);
		edgeIds.add(step.edgeId);
		cursor = step.prevId;
		hops += 1;
	}

	return { nodeIds, edgeIds, hopCount: hops };
}

