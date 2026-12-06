/**
 * High-DPI Canvas2D renderer for both 2D planar and 3D perspective views.
 * Handles cached additive glow sprites, parallax starfield, tag cluster nebulae,
 * degree-calibrated animated energy pulses, custom node shapes, and priority label layout.
 */
import {
	AstraGraphSettings,
	CameraState,
	DragLinkPreview,
	GraphData,
	GraphEdge,
	GraphNode,
	LassoSelectionRect,
	ThemePalette,
} from '../types';
import { hashString, mixColors, rgba } from './themes';

export interface ProjectedNode {
	node: GraphNode;
	sx: number;
	sy: number;
	sr: number;
	scale: number;
	depth: number;
	depthAlpha: number;
	visible: boolean;
}

export interface RenderOptions {
	width: number;
	height: number;
	dpr: number;
	timeMs: number;
	is3d: boolean;
	hoveredNodeId: string | null;
	hoveredClusterTag: string | null;
	selectedNodeId: string | null;
	multiSelectedIds?: Set<string> | null;
	pathStartNodeId: string | null;
	pathNodeIds: Set<string> | null;
	pathEdgeIds: Set<string> | null;
	boostedNodeIds?: Set<string> | null;
	dragLink?: DragLinkPreview | null;
	lassoRect?: LassoSelectionRect | null;
}

interface Point2D {
	x: number;
	y: number;
}

interface RippleWave {
	nodeId: string;
	color: string;
	startMs: number;
	durationMs: number;
}

interface StarParticle {
	nx: number;
	ny: number;
	nz: number;
	size: number;
	alpha: number;
	phase: number;
	speed: number;
}

function createStarfield(count = 64): StarParticle[] {
	const stars: StarParticle[] = [];
	for (let i = 0; i < count; i++) {
		const h1 = hashString(`star:${i}:a`);
		const h2 = hashString(`star:${i}:b`);
		const h3 = hashString(`star:${i}:c`);
		stars.push({
			nx: ((h1 % 2000) / 1000) - 1,
			ny: ((h2 % 2000) / 1000) - 1,
			nz: (h3 % 1000) / 1000,
			size: Math.max(0.5, 0.6 + ((h1 >>> 8) % 10) * 0.13),
			alpha: Math.max(0.05, 0.08 + ((h2 >>> 8) % 10) * 0.022),
			phase: ((h3 >>> 6) % 628) / 100,
			speed: Math.max(0.3, 0.7 + ((h1 >>> 12) % 10) * 0.14),
		});
	}
	return stars;
}

/** Renders the graph frame and maintains screen-space projections for hit testing. */
export class FuturisticGraphRenderer {
	private glowCache = new Map<string, HTMLCanvasElement>();
	private lastProjected: ProjectedNode[] = [];
	private projectedMap = new Map<string, ProjectedNode>();
	private ripples: RippleWave[] = [];
	private stars: StarParticle[] = createStarfield(68);

	clearCache(): void {
		this.glowCache.clear();
	}

	triggerRipple(nodeId: string, color: string, durationMs = 700): void {
		this.ripples.push({
			nodeId,
			color,
			startMs: performance.now(),
			durationMs,
		});
		if (this.ripples.length > 16) {
			this.ripples.shift();
		}
	}

	private getGlowSprite(color: string, isLight: boolean): HTMLCanvasElement {
		const key = `${color}:${isLight ? 'L' : 'D'}`;
		const existing = this.glowCache.get(key);
		if (existing) return existing;

		if (this.glowCache.size > 140) {
			this.glowCache.clear();
		}

		const size = 96;
		const half = size / 2;
		const offscreen = createEl('canvas');
		offscreen.width = size;
		offscreen.height = size;
		const octx = offscreen.getContext('2d');
		if (octx) {
			const grad = octx.createRadialGradient(half, half, 0, half, half, half);
			if (isLight) {
				grad.addColorStop(0, rgba(color, 0.55));
				grad.addColorStop(0.3, rgba(color, 0.22));
				grad.addColorStop(0.65, rgba(color, 0.06));
				grad.addColorStop(1, rgba(color, 0));
			} else {
				grad.addColorStop(0, rgba(color, 0.95));
				grad.addColorStop(0.22, rgba(color, 0.42));
				grad.addColorStop(0.55, rgba(color, 0.11));
				grad.addColorStop(1, rgba(color, 0));
			}
			octx.fillStyle = grad;
			octx.fillRect(0, 0, size, size);
		}

		this.glowCache.set(key, offscreen);
		return offscreen;
	}

	projectWorldPoint(
		x: number,
		y: number,
		z: number,
		camera: CameraState,
		width: number,
		height: number,
		is3d: boolean,
		fov: number,
	): { sx: number; sy: number; scale: number; depth: number; visible: boolean } {
		if (!is3d) {
			const sx = width * 0.5 + (x - camera.panX) * camera.zoom;
			const sy = height * 0.5 + (y - camera.panY) * camera.zoom;
			return {
				sx,
				sy,
				scale: camera.zoom,
				depth: 0,
				visible: sx > -200 && sx < width + 200 && sy > -200 && sy < height + 200,
			};
		}

		const dx = x - camera.targetX;
		const dy = y - camera.targetY;
		const dz = z - camera.targetZ;

		const cosY = Math.cos(camera.yaw);
		const sinY = Math.sin(camera.yaw);
		const cosP = Math.cos(camera.pitch);
		const sinP = Math.sin(camera.pitch);

		const rx = dx * cosY - dz * sinY;
		const rz1 = dx * sinY + dz * cosY;

		const ry = dy * cosP - rz1 * sinP;
		const rz = dy * sinP + rz1 * cosP;

		const depth = camera.distance + rz;
		if (depth <= 35) {
			return { sx: 0, sy: 0, scale: 0, depth, visible: false };
		}

		const scale = fov / depth;
		const sx = width * 0.5 + rx * scale;
		const sy = height * 0.5 + ry * scale;

		return {
			sx,
			sy,
			scale,
			depth,
			visible: sx > -240 && sx < width + 240 && sy > -240 && sy < height + 240,
		};
	}

	screenDeltaToWorld3D(
		dxScreen: number,
		dyScreen: number,
		nodeDepth: number,
		camera: CameraState,
		fov: number,
	): { dx: number; dy: number; dz: number } {
		const scale = Math.max(35, nodeDepth) / fov;
		const vx = dxScreen * scale;
		const vy = dyScreen * scale;

		const cosY = Math.cos(camera.yaw);
		const sinY = Math.sin(camera.yaw);
		const cosP = Math.cos(camera.pitch);
		const sinP = Math.sin(camera.pitch);

		const py = vy * cosP;
		const pz1 = -vy * sinP;

		const wx = vx * cosY + pz1 * sinY;
		const wz = -vx * sinY + pz1 * cosY;

		return { dx: wx, dy: py, dz: wz };
	}

	screenToWorld2D(
		sx: number,
		sy: number,
		camera: CameraState,
		width: number,
		height: number,
	): Point2D {
		return {
			x: camera.panX + (sx - width * 0.5) / camera.zoom,
			y: camera.panY + (sy - height * 0.5) / camera.zoom,
		};
	}

	hitTestNode(sx: number, sy: number): GraphNode | null {
		for (let i = this.lastProjected.length - 1; i >= 0; i--) {
			const p = this.lastProjected[i];
			if (!p || !p.visible) continue;
			const hitR = Math.max(10, p.sr + 6);
			const dx = sx - p.sx;
			const dy = sy - p.sy;
			if (dx * dx + dy * dy <= hitR * hitR) {
				return p.node;
			}
		}
		return null;
	}

	getProjectedNode(nodeId: string): ProjectedNode | undefined {
		return this.projectedMap.get(nodeId);
	}

	getNodesInScreenRect(x1: number, y1: number, x2: number, y2: number): string[] {
		const minX = Math.min(x1, x2);
		const maxX = Math.max(x1, x2);
		const minY = Math.min(y1, y2);
		const maxY = Math.max(y1, y2);
		const ids: string[] = [];
		for (const p of this.lastProjected) {
			if (!p.visible) continue;
			if (p.sx >= minX && p.sx <= maxX && p.sy >= minY && p.sy <= maxY) {
				ids.push(p.node.id);
			}
		}
		return ids;
	}

	hitTestSuggestedEdge(sx: number, sy: number, edges: GraphEdge[]): GraphEdge | null {
		for (const edge of edges) {
			if (edge.kind !== 'suggested') continue;
			const s = this.projectedMap.get(edge.sourceId);
			const t = this.projectedMap.get(edge.targetId);
			if (!s || !t || !s.visible || !t.visible) continue;
			const dx = t.sx - s.sx;
			const dy = t.sy - s.sy;
			const lenSq = dx * dx + dy * dy;
			if (lenSq < 16) continue;
			const proj = Math.max(0, Math.min(1, ((sx - s.sx) * dx + (sy - s.sy) * dy) / lenSq));
			const px = s.sx + dx * proj;
			const py = s.sy + dy * proj;
			if (Math.hypot(sx - px, sy - py) <= 9) {
				return edge;
			}
		}
		return null;
	}

	render(
		ctx: CanvasRenderingContext2D,
		data: GraphData,
		camera: CameraState,
		settings: AstraGraphSettings,
		theme: ThemePalette,
		opts: RenderOptions,
	): void {
		const {
			width,
			height,
			dpr,
			timeMs,
			is3d,
			hoveredNodeId,
			hoveredClusterTag,
			selectedNodeId,
			multiSelectedIds,
			pathStartNodeId,
			pathNodeIds,
			pathEdgeIds,
			boostedNodeIds,
			dragLink,
			lassoRect,
		} = opts;
		const timeSec = timeMs * 0.001;

		ctx.save();
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

		// 1. Futuristic Background & Parallax Starfield
		this.drawBackground(ctx, width, height, camera, settings, theme, is3d, timeSec);

		// 2. Project all nodes
		this.lastProjected = [];
		this.projectedMap.clear();

		for (const node of data.nodes) {
			const proj = this.projectWorldPoint(
				node.x,
				node.y,
				node.z,
				camera,
				width,
				height,
				is3d,
				settings.fov3d,
			);
			const sr = Math.max(1.4, node.radius * proj.scale);

			let depthAlpha = 1;
			if (is3d && settings.depthFog3d > 0) {
				const norm = (proj.depth - camera.distance * 0.55) / (camera.distance * 1.15);
				const fog = Math.max(0, Math.min(1, norm));
				depthAlpha = Math.max(0.18, 1 - fog * settings.depthFog3d * 0.85);
			}

			const item: ProjectedNode = {
				node,
				sx: proj.sx,
				sy: proj.sy,
				sr,
				scale: proj.scale,
				depth: proj.depth,
				depthAlpha,
				visible: proj.visible,
			};
			this.lastProjected.push(item);
			this.projectedMap.set(node.id, item);
		}

		if (is3d) {
			this.lastProjected.sort((a, b) => b.depth - a.depth);
		}

		// Compute 1-hop & 2-hop focus neighborhoods
		const focusNodeId = hoveredNodeId ?? selectedNodeId;
		let hop1Ids: Set<string> | null = null;
		let hop2Ids: Set<string> | null = null;
		if (focusNodeId) {
			hop1Ids = new Set<string>([focusNodeId]);
			for (const edge of data.edges) {
				if (edge.sourceId === focusNodeId) hop1Ids.add(edge.targetId);
				if (edge.targetId === focusNodeId) hop1Ids.add(edge.sourceId);
			}
			if (settings.twoHopHover) {
				hop2Ids = new Set<string>();
				for (const edge of data.edges) {
					if (hop1Ids.has(edge.sourceId) && !hop1Ids.has(edge.targetId)) {
						hop2Ids.add(edge.targetId);
					}
					if (hop1Ids.has(edge.targetId) && !hop1Ids.has(edge.sourceId)) {
						hop2Ids.add(edge.sourceId);
					}
				}
			}
		}

		// 3. Tag Cluster Nebulae & Filaments
		if (settings.showClusterNebulae && data.clusters.length > 0) {
			this.drawClusterNebulae(
				ctx,
				data,
				camera,
				settings,
				theme,
				width,
				height,
				is3d,
				hoveredClusterTag,
				focusNodeId,
			);
		}

		// 4. Links, Animated Pulses, Path Highway & Directional Arrows
		this.drawEdges(
			ctx,
			data.edges,
			settings,
			theme,
			timeSec,
			is3d,
			focusNodeId,
			hop1Ids,
			hoveredClusterTag,
			pathEdgeIds,
			boostedNodeIds ?? null,
		);

		// 5. Glowing Nodes, Hub Rings & Expanding Ripples
		this.drawNodes(
			ctx,
			settings,
			theme,
			timeSec,
			timeMs,
			focusNodeId,
			hop1Ids,
			hop2Ids,
			hoveredClusterTag,
			pathStartNodeId,
			pathNodeIds,
			multiSelectedIds ?? null,
		);

		// 6. Crisp Labels & Cluster Centroid Badges
		this.drawLabels(
			ctx,
			data,
			camera,
			settings,
			theme,
			width,
			height,
			is3d,
			focusNodeId,
			hop1Ids,
			hop2Ids,
			hoveredClusterTag,
			pathNodeIds,
		);

		// 7. Interactive Drag-to-Link Tether & Lasso Selection Box
		this.drawInteractionOverlays(ctx, theme, dragLink ?? null, lassoRect ?? null);

		ctx.restore();
	}

	private drawBackground(
		ctx: CanvasRenderingContext2D,
		width: number,
		height: number,
		camera: CameraState,
		settings: AstraGraphSettings,
		theme: ThemePalette,
		is3d: boolean,
		timeSec: number,
	): void {
		const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
		bgGrad.addColorStop(0, theme.bgTop);
		bgGrad.addColorStop(1, theme.bgBottom);
		ctx.fillStyle = bgGrad;
		ctx.fillRect(0, 0, width, height);

		// Subtle ambient central nebula glow
		const rad = Math.max(width, height) * 0.62;
		const radial = ctx.createRadialGradient(
			width * 0.5,
			height * 0.45,
			0,
			width * 0.5,
			height * 0.45,
			rad,
		);
		radial.addColorStop(0, theme.bgRadial);
		radial.addColorStop(1, 'rgba(0,0,0,0)');
		ctx.fillStyle = radial;
		ctx.fillRect(0, 0, width, height);

		// Soft cinematic edge vignette for dark themes
		if (!theme.isLight) {
			const vig = ctx.createRadialGradient(
				width * 0.5,
				height * 0.5,
				Math.min(width, height) * 0.36,
				width * 0.5,
				height * 0.5,
				Math.max(width, height) * 0.78,
			);
			vig.addColorStop(0, 'rgba(0,0,0,0)');
			vig.addColorStop(1, 'rgba(0,0,0,0.42)');
			ctx.fillStyle = vig;
			ctx.fillRect(0, 0, width, height);
		}

		// Parallax cosmic micro-starfield
		if (settings.showStarfield && !theme.isLight) {
			const panShiftX = is3d ? -camera.yaw * 160 : -camera.panX * 0.14;
			const panShiftY = is3d ? camera.pitch * 130 : -camera.panY * 0.14;

			for (const s of this.stars) {
				const parallax = 0.35 + s.nz * 0.65;
				const rawX = (((s.nx * 0.5 + 0.5) * width + panShiftX * parallax) % width + width) % width;
				const rawY = (((s.ny * 0.5 + 0.5) * height + panShiftY * parallax) % height + height) % height;
				const twinkle = 0.55 + 0.45 * Math.sin(timeSec * s.speed + s.phase);
				ctx.fillStyle = rgba(theme.labelColor, s.alpha * twinkle);
				ctx.beginPath();
				ctx.arc(rawX, rawY, s.size, 0, Math.PI * 2);
				ctx.fill();
			}
		}

		if (!settings.showMinimapGrid) return;

		if (!is3d) {
			if (settings.layoutMode === 'orbital') {
				const center = this.projectWorldPoint(0, 0, 0, camera, width, height, false, settings.fov3d);
				ctx.save();
				ctx.strokeStyle = theme.gridColor;
				ctx.lineWidth = 1;
				ctx.setLineDash([4, 8]);
				for (const r of [90, 175, 260, 345]) {
					ctx.beginPath();
					ctx.arc(center.sx, center.sy, r * camera.zoom, 0, Math.PI * 2);
					ctx.stroke();
				}
				ctx.setLineDash([]);
				ctx.restore();
			} else if (settings.layoutMode === 'sphere') {
				const center = this.projectWorldPoint(0, 0, 0, camera, width, height, false, settings.fov3d);
				ctx.save();
				ctx.strokeStyle = theme.gridColor;
				ctx.lineWidth = 1;
				ctx.setLineDash([3, 7]);
				for (const r of [110, 210]) {
					ctx.beginPath();
					ctx.arc(center.sx, center.sy, r * camera.zoom, 0, Math.PI * 2);
					ctx.stroke();
				}
				ctx.setLineDash([]);
				ctx.restore();
			} else if (settings.layoutMode === 'helix') {
				const p1 = this.projectWorldPoint(-320, 0, 0, camera, width, height, false, settings.fov3d);
				const p2 = this.projectWorldPoint(320, 0, 0, camera, width, height, false, settings.fov3d);
				ctx.save();
				ctx.strokeStyle = theme.gridColor;
				ctx.lineWidth = 1;
				ctx.setLineDash([4, 8]);
				ctx.beginPath();
				ctx.moveTo(p1.sx, p1.sy);
				ctx.lineTo(p2.sx, p2.sy);
				ctx.stroke();
				ctx.setLineDash([]);
				ctx.restore();
			} else {
				const spacing = 48 * Math.pow(2, Math.floor(Math.log2(Math.max(0.25, 1 / camera.zoom))));
				const stepPx = spacing * camera.zoom;
				if (stepPx >= 16 && stepPx <= 140) {
					const worldLeft = camera.panX - (width * 0.5) / camera.zoom;
					const worldTop = camera.panY - (height * 0.5) / camera.zoom;
					const startX = Math.floor(worldLeft / spacing) * spacing;
					const startY = Math.floor(worldTop / spacing) * spacing;

					ctx.fillStyle = theme.gridColor;
					for (let wx = startX; wx < worldLeft + width / camera.zoom + spacing; wx += spacing) {
						const sx = width * 0.5 + (wx - camera.panX) * camera.zoom;
						for (let wy = startY; wy < worldTop + height / camera.zoom + spacing; wy += spacing) {
							const sy = height * 0.5 + (wy - camera.panY) * camera.zoom;
							ctx.fillRect(sx - 0.75, sy - 0.75, 1.5, 1.5);
						}
					}
				}
			}
		} else {
			// Minimal 3D holographic polar horizon ring below the constellation
			const floorY = settings.layoutMode === 'orbital' ? 0 : 230;
			const rings = [140, 260, 400, 540];
			ctx.lineWidth = 1;
			ctx.strokeStyle = theme.gridColor;

			for (const r of rings) {
				ctx.beginPath();
				let started = false;
				const segments = 56;
				for (let i = 0; i <= segments; i++) {
					const a = (i / segments) * Math.PI * 2;
					const p = this.projectWorldPoint(
						Math.cos(a) * r,
						floorY,
						Math.sin(a) * r,
						camera,
						width,
						height,
						true,
						settings.fov3d,
					);
					if (!p.visible) {
						started = false;
						continue;
					}
					if (!started) {
						ctx.moveTo(p.sx, p.sy);
						started = true;
					} else {
						ctx.lineTo(p.sx, p.sy);
					}
				}
				ctx.stroke();
			}

			for (let k = 0; k < 6; k++) {
				const a = (k / 6) * Math.PI * 2;
				const p1 = this.projectWorldPoint(
					Math.cos(a) * 140,
					floorY,
					Math.sin(a) * 140,
					camera,
					width,
					height,
					true,
					settings.fov3d,
				);
				const p2 = this.projectWorldPoint(
					Math.cos(a) * 540,
					floorY,
					Math.sin(a) * 540,
					camera,
					width,
					height,
					true,
					settings.fov3d,
				);
				if (p1.visible && p2.visible) {
					ctx.beginPath();
					ctx.moveTo(p1.sx, p1.sy);
					ctx.lineTo(p2.sx, p2.sy);
					ctx.stroke();
				}
			}
		}
	}

	private drawClusterNebulae(
		ctx: CanvasRenderingContext2D,
		data: GraphData,
		camera: CameraState,
		settings: AstraGraphSettings,
		theme: ThemePalette,
		width: number,
		height: number,
		is3d: boolean,
		hoveredClusterTag: string | null,
		focusNodeId: string | null,
	): void {
		const clustersToDraw = data.clusters
			.filter((c) => c.nodeIds.length >= 2)
			.map((c) => ({
				cluster: c,
				proj: this.projectWorldPoint(
					c.cx,
					c.cy,
					c.cz,
					camera,
					width,
					height,
					is3d,
					settings.fov3d,
				),
			}))
			.filter((item) => item.proj.visible);

		if (is3d) {
			clustersToDraw.sort((a, b) => b.proj.depth - a.proj.depth);
		}

		ctx.save();
		for (const { cluster, proj } of clustersToDraw) {
			const screenR = Math.max(28, cluster.radius * proj.scale);
			if (!Number.isFinite(proj.sx) || !Number.isFinite(proj.sy) || !Number.isFinite(screenR)) {
				continue;
			}
			const isHoveredCluster = hoveredClusterTag === cluster.tag;
			const baseAlpha = isHoveredCluster
				? 0.22
				: focusNodeId
					? 0.04
					: theme.isLight
						? 0.08
						: 0.11;

			const grad = ctx.createRadialGradient(
				proj.sx,
				proj.sy,
				screenR * 0.1,
				proj.sx,
				proj.sy,
				screenR,
			);
			grad.addColorStop(0, rgba(cluster.color, baseAlpha));
			grad.addColorStop(0.55, rgba(cluster.color, baseAlpha * 0.45));
			grad.addColorStop(1, rgba(cluster.color, 0));

			ctx.fillStyle = grad;
			ctx.beginPath();
			ctx.arc(proj.sx, proj.sy, screenR, 0, Math.PI * 2);
			ctx.fill();

			if (isHoveredCluster || (settings.showClusterLabels && screenR > 42)) {
				ctx.strokeStyle = rgba(cluster.color, isHoveredCluster ? 0.46 : 0.14);
				ctx.lineWidth = isHoveredCluster ? 1.4 : 0.8;
				ctx.setLineDash([4, 6]);
				ctx.beginPath();
				ctx.arc(proj.sx, proj.sy, screenR * 0.86, 0, Math.PI * 2);
				ctx.stroke();
				ctx.setLineDash([]);
			}

			// Gossamer constellation filaments when hovering a cluster chip
			if (isHoveredCluster && cluster.nodeIds.length <= 24) {
				ctx.strokeStyle = rgba(cluster.color, 0.22);
				ctx.lineWidth = 0.9;
				for (let i = 0; i < cluster.nodeIds.length; i++) {
					const idA = cluster.nodeIds[i];
					const pA = idA ? this.projectedMap.get(idA) : undefined;
					if (!pA || !pA.visible) continue;
					for (let j = i + 1; j < cluster.nodeIds.length; j++) {
						const idB = cluster.nodeIds[j];
						const pB = idB ? this.projectedMap.get(idB) : undefined;
						if (!pB || !pB.visible) continue;
						ctx.beginPath();
						ctx.moveTo(pA.sx, pA.sy);
						ctx.lineTo(pB.sx, pB.sy);
						ctx.stroke();
					}
				}
			}
		}
		ctx.restore();
	}

	private computeControlPoint(
		x1: number,
		y1: number,
		x2: number,
		y2: number,
		edge: GraphEdge,
		curvedLinks: boolean,
	): Point2D | null {
		if (!curvedLinks && !edge.bidirectional) return null;
		const dx = x2 - x1;
		const dy = y2 - y1;
		const len = Math.hypot(dx, dy);
		if (len < 12) return null;
		const nx = -dy / len;
		const ny = dx / len;
		const curvature = edge.bidirectional
			? Math.min(34, len * 0.16) * edge.curveOffset
			: Math.min(24, len * 0.1) * edge.curveOffset;
		return {
			x: (x1 + x2) * 0.5 + nx * curvature,
			y: (y1 + y2) * 0.5 + ny * curvature,
		};
	}

	private drawEdges(
		ctx: CanvasRenderingContext2D,
		edges: GraphEdge[],
		settings: AstraGraphSettings,
		theme: ThemePalette,
		timeSec: number,
		is3d: boolean,
		focusNodeId: string | null,
		hop1Ids: Set<string> | null,
		hoveredClusterTag: string | null,
		pathEdgeIds: Set<string> | null,
		boostedNodeIds: Set<string> | null,
	): void {
		const drawItems: Array<{ edge: GraphEdge; s: ProjectedNode; t: ProjectedNode; avgDepth: number }> = [];

		for (const edge of edges) {
			const s = this.projectedMap.get(edge.sourceId);
			const t = this.projectedMap.get(edge.targetId);
			if (!s || !t || (!s.visible && !t.visible)) continue;
			if (is3d && (s.depth <= 35 || t.depth <= 35)) continue;
			drawItems.push({ edge, s, t, avgDepth: (s.depth + t.depth) * 0.5 });
		}

		if (is3d) {
			drawItems.sort((a, b) => b.avgDepth - a.avgDepth);
		}

		const pulseGlowSprite = settings.animatePulses
			? this.getGlowSprite(theme.pulseColor, theme.isLight)
			: null;

		let maxGraphDegree = 1;
		for (const item of drawItems) {
			if (item.edge.source.degree > maxGraphDegree) maxGraphDegree = item.edge.source.degree;
			if (item.edge.target.degree > maxGraphDegree) maxGraphDegree = item.edge.target.degree;
		}

		for (const { edge, s, t } of drawItems) {
			const isPathEdge = pathEdgeIds ? pathEdgeIds.has(edge.id) : false;
			const isOutgoingFromFocus = focusNodeId !== null && edge.sourceId === focusNodeId;
			const isIncomingToFocus = focusNodeId !== null && edge.targetId === focusNodeId;
			const isConnectedToFocus = isOutgoingFromFocus || isIncomingToFocus;
			const isHop2Edge =
				settings.twoHopHover &&
				hop1Ids !== null &&
				!isConnectedToFocus &&
				(hop1Ids.has(edge.sourceId) || hop1Ids.has(edge.targetId));

			const isClusterHighlighted =
				hoveredClusterTag !== null &&
				(edge.source.primaryTag === hoveredClusterTag ||
					edge.target.primaryTag === hoveredClusterTag);

			let alpha = settings.linkOpacity;
			if (edge.kind === 'unresolved') alpha *= 0.65;
			if (edge.kind === 'tag') alpha *= 0.72;
			if (edge.kind === 'suggested') alpha = Math.max(0.14, settings.linkOpacity * 0.6);

			const isBoosted =
				boostedNodeIds !== null &&
				(boostedNodeIds.has(edge.sourceId) || boostedNodeIds.has(edge.targetId));

			if (pathEdgeIds) {
				alpha = isPathEdge ? 0.98 : alpha * 0.16;
			} else if (focusNodeId) {
				alpha = isConnectedToFocus
					? Math.min(0.95, settings.linkOpacity * 2.6 + 0.25)
					: isHop2Edge
						? Math.max(0.14, alpha * 0.55)
						: alpha * 0.14;
			} else if (hoveredClusterTag) {
				alpha = isClusterHighlighted ? Math.min(0.88, settings.linkOpacity * 2.2 + 0.15) : alpha * 0.22;
			} else if (isBoosted) {
				alpha = Math.min(0.92, alpha * 2.0 + 0.2);
			}

			alpha *= Math.min(s.depthAlpha, t.depthAlpha);
			if (alpha < 0.015) continue;

			const cp = this.computeControlPoint(s.sx, s.sy, t.sx, t.sy, edge, settings.curvedLinks);

			let edgeColor: string;
			if (isPathEdge) {
				edgeColor = theme.nodeActive;
			} else if (edge.kind === 'suggested') {
				edgeColor = theme.accent;
			} else if (isIncomingToFocus) {
				edgeColor = mixColors(edge.source.color, theme.nodeIncoming, 0.55);
			} else if (isOutgoingFromFocus) {
				edgeColor = mixColors(edge.target.color, theme.linkHighlight, 0.55);
			} else if (edge.kind === 'frontmatter') {
				edgeColor = mixColors(edge.source.color, theme.nodeIncoming, 0.6);
			} else if (edge.kind === 'unresolved') {
				edgeColor = theme.nodeUnresolved;
			} else {
				edgeColor = mixColors(edge.source.color, edge.target.color, 0.5);
			}

			ctx.save();
			ctx.strokeStyle = rgba(edgeColor, alpha);
			ctx.lineWidth = isPathEdge
				? Math.max(2.4, 2.8 * Math.min(s.scale, 1.4))
				: isConnectedToFocus || isBoosted
					? Math.max(1.4, 2.0 * Math.min(s.scale, 1.4))
					: Math.max(0.65, 1.05 * Math.min((s.scale + t.scale) * 0.5, 1.2));

			if (edge.kind === 'suggested' && !isPathEdge) {
				ctx.setLineDash([2, 5]);
			} else if (edge.kind === 'frontmatter' && !isPathEdge) {
				ctx.setLineDash([7, 3]);
			} else if (edge.kind === 'unresolved' && !isPathEdge) {
				ctx.setLineDash([4, 5]);
			}

			ctx.beginPath();
			ctx.moveTo(s.sx, s.sy);
			if (cp) {
				ctx.quadraticCurveTo(cp.x, cp.y, t.sx, t.sy);
			} else {
				ctx.lineTo(t.sx, t.sy);
			}
			ctx.stroke();
			ctx.setLineDash([]);

			// Directional Arrowhead near target perimeter
			if (settings.showArrows && edge.kind !== 'suggested') {
				const segLen = Math.hypot(t.sx - s.sx, t.sy - s.sy);
				if (segLen > t.sr + 10) {
					let dirX: number;
					let dirY: number;
					if (cp) {
						dirX = t.sx - cp.x;
						dirY = t.sy - cp.y;
					} else {
						dirX = t.sx - s.sx;
						dirY = t.sy - s.sy;
					}
					const dirLen = Math.hypot(dirX, dirY) || 1;
					const ux = dirX / dirLen;
					const uy = dirY / dirLen;

					const tipX = t.sx - ux * (t.sr + 3);
					const tipY = t.sy - uy * (t.sr + 3);
					const arrowLen =
						(isPathEdge ? 9.5 : isConnectedToFocus ? 8.5 : 6.2) *
						settings.arrowSize *
						Math.max(0.55, Math.min(1.25, t.scale));
					const halfWidth = arrowLen * 0.48;

					const baseX = tipX - ux * arrowLen;
					const baseY = tipY - uy * arrowLen;
					const perpX = -uy;
					const perpY = ux;

					ctx.fillStyle = rgba(
						isPathEdge ? theme.nodeActive : isConnectedToFocus ? edgeColor : edgeColor,
						Math.min(1, alpha * 1.65 + 0.12),
					);
					ctx.beginPath();
					ctx.moveTo(tipX, tipY);
					ctx.lineTo(baseX + perpX * halfWidth, baseY + perpY * halfWidth);
					ctx.lineTo(tipX - ux * arrowLen * 0.72, tipY - uy * arrowLen * 0.72);
					ctx.lineTo(baseX - perpX * halfWidth, baseY - perpY * halfWidth);
					ctx.closePath();
					ctx.fill();
				}
			}

			// Animated Energy Pulses along the link (calibrated relative to graph degree)
			const shouldPulse =
				settings.animatePulses &&
				edge.kind !== 'unresolved' &&
				edge.kind !== 'suggested' &&
				(isPathEdge || isBoosted || (!pathEdgeIds && (!focusNodeId || isConnectedToFocus)));
			if (shouldPulse) {
				const baseDensity = Math.max(1, Math.min(3, Math.round(settings.pulseDensity)));
				const hubLinks = Math.max(edge.source.degree, edge.target.degree);
				const degreeNorm = settings.adaptivePulseSpeed
					? Math.min(1, Math.max(0, (hubLinks - 1) / Math.max(4, maxGraphDegree - 1)))
					: 0.5;

				let density: number;
				if (isPathEdge) {
					density = Math.max(2, baseDensity);
				} else if (settings.adaptivePulseSpeed) {
					if (degreeNorm < 0.35) {
						density = Math.max(1, baseDensity - 1);
					} else if (degreeNorm < 0.75) {
						density = baseDensity;
					} else {
						density = Math.min(4, baseDensity + 1);
					}
				} else {
					density = baseDensity;
				}

				const degreeSpeedMult = settings.adaptivePulseSpeed
					? 0.65 + degreeNorm * 0.9
					: 1;
				const saveBoost = isBoosted ? 1.45 : 1;
				const speed =
					settings.pulseSpeed *
					degreeSpeedMult *
					saveBoost *
					(isPathEdge ? 0.52 : isConnectedToFocus ? 0.38 : 0.22);
				const tailLen = 0.065 + degreeNorm * 0.045;

				for (let pIdx = 0; pIdx < density; pIdx++) {
					const rawT = (timeSec * speed + edge.phase + pIdx / density) % 1;
					const pt = this.evalCurvePoint(s.sx, s.sy, cp, t.sx, t.sy, rawT);
					const tailT = Math.max(0, rawT - tailLen);
					const tailPt = this.evalCurvePoint(s.sx, s.sy, cp, t.sx, t.sy, tailT);

					const pulseAlpha =
						Math.sin(rawT * Math.PI) *
						(isPathEdge || isConnectedToFocus ? 0.96 : 0.65) *
						Math.min(s.depthAlpha, t.depthAlpha);
					if (pulseAlpha <= 0.03) continue;

					if (
						!Number.isFinite(pt.x) ||
						!Number.isFinite(pt.y) ||
						!Number.isFinite(tailPt.x) ||
						!Number.isFinite(tailPt.y)
					) {
						continue;
					}
					const tailGrad = ctx.createLinearGradient(tailPt.x, tailPt.y, pt.x, pt.y);
					tailGrad.addColorStop(0, rgba(edgeColor, 0));
					tailGrad.addColorStop(1, rgba(theme.pulseColor, pulseAlpha));

					ctx.strokeStyle = tailGrad;
					ctx.lineWidth = isPathEdge ? 2.8 : isConnectedToFocus ? 2.2 : 1.5;
					ctx.beginPath();
					ctx.moveTo(tailPt.x, tailPt.y);
					ctx.lineTo(pt.x, pt.y);
					ctx.stroke();

					if (pulseGlowSprite) {
						const spriteSize =
							(isPathEdge ? 19 : isConnectedToFocus ? 16 : 11) *
							Math.max(0.5, Math.min(1.3, t.scale));
						if (!theme.isLight) {
							ctx.globalCompositeOperation = 'lighter';
						}
						ctx.globalAlpha = pulseAlpha;
						ctx.drawImage(
							pulseGlowSprite,
							pt.x - spriteSize * 0.5,
							pt.y - spriteSize * 0.5,
							spriteSize,
							spriteSize,
						);
						ctx.globalCompositeOperation = 'source-over';
						ctx.globalAlpha = 1;
					}
				}
			}

			ctx.restore();
		}
	}

	private evalCurvePoint(
		x1: number,
		y1: number,
		cp: Point2D | null,
		x2: number,
		y2: number,
		t: number,
	): Point2D {
		if (!cp) {
			return {
				x: x1 + (x2 - x1) * t,
				y: y1 + (y2 - y1) * t,
			};
		}
		const inv = 1 - t;
		return {
			x: inv * inv * x1 + 2 * inv * t * cp.x + t * t * x2,
			y: inv * inv * y1 + 2 * inv * t * cp.y + t * t * y2,
		};
	}

	private drawNodes(
		ctx: CanvasRenderingContext2D,
		settings: AstraGraphSettings,
		theme: ThemePalette,
		timeSec: number,
		timeMs: number,
		focusNodeId: string | null,
		hop1Ids: Set<string> | null,
		hop2Ids: Set<string> | null,
		hoveredClusterTag: string | null,
		pathStartNodeId: string | null,
		pathNodeIds: Set<string> | null,
		multiSelectedIds: Set<string> | null,
	): void {
		// Prune finished ripples
		this.ripples = this.ripples.filter((r) => timeMs - r.startMs < r.durationMs);

		for (const item of this.lastProjected) {
			if (!item.visible) continue;
			const { node, sx, sy, sr, depthAlpha } = item;

			const isHovered = focusNodeId === node.id;
			const isHop1 = hop1Ids ? hop1Ids.has(node.id) : false;
			const isHop2 = hop2Ids ? hop2Ids.has(node.id) : false;
			const isPathNode = pathNodeIds ? pathNodeIds.has(node.id) : false;
			const isPathStart = pathStartNodeId === node.id;
			const isClusterHit =
				hoveredClusterTag !== null &&
				(node.primaryTag === hoveredClusterTag || node.tags.includes(hoveredClusterTag));

			let focusAlpha = 1;
			if (pathNodeIds) {
				focusAlpha = isPathNode ? 1 : 0.16;
			} else if (focusNodeId) {
				focusAlpha = isHop1 ? 1 : isHop2 ? 0.5 : 0.14;
			} else if (hoveredClusterTag && !isClusterHit) {
				focusAlpha = 0.18;
			}

			const finalAlpha = Math.max(0.08, focusAlpha * depthAlpha);
			const nodeColor = isPathNode
				? theme.nodeActive
				: node.isActive && !node.primaryTag
					? theme.nodeActive
					: node.color;

			ctx.save();

			// 1. Additive Glow Halo
			if (settings.glowIntensity > 0 && node.kind !== 'unresolved') {
				const glowBoost =
					isHovered || isPathNode
						? 1.65
						: node.isActive
							? 1.35
							: isHop1
								? 1.2
								: 1.0;
				const glowSize = sr * (3.8 + settings.glowIntensity * 2.5) * glowBoost;
				const sprite = this.getGlowSprite(nodeColor, theme.isLight);

				if (!theme.isLight) {
					ctx.globalCompositeOperation = 'lighter';
				}
				ctx.globalAlpha = Math.min(1, finalAlpha * (0.45 + settings.glowIntensity * 0.35));
				ctx.drawImage(
					sprite,
					sx - glowSize * 0.5,
					sy - glowSize * 0.5,
					glowSize,
					glowSize,
				);
				ctx.globalCompositeOperation = 'source-over';
			}

			// 2. Rotating Segmented Telemetry Ring on Hub Nodes (degree >= 4)
			if (settings.showHubRings && node.degree >= 4 && node.kind === 'note' && sr >= 4) {
				const ringR = sr + 4.5;
				const rot = timeSec * 0.45 + (hashString(node.id) % 100) * 0.06;
				ctx.globalAlpha = finalAlpha * 0.42;
				ctx.strokeStyle = nodeColor;
				ctx.lineWidth = 1;
				ctx.beginPath();
				ctx.arc(sx, sy, ringR, rot, rot + Math.PI * 0.65);
				ctx.stroke();
				ctx.beginPath();
				ctx.arc(sx, sy, ringR, rot + Math.PI, rot + Math.PI * 1.65);
				ctx.stroke();
			}

			// 3. Active Note Pulsing Beacon Ring
			if (node.isActive || isPathStart) {
				const wave = (Math.sin(timeSec * 2.8) + 1) * 0.5;
				const ringR = sr + 4 + wave * 7;
				ctx.globalAlpha = finalAlpha * (0.78 - wave * 0.45);
				ctx.strokeStyle = isPathStart ? theme.pulseColor : theme.nodeActive;
				ctx.lineWidth = 1.4;
				ctx.beginPath();
				ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
				ctx.stroke();
			}

			// 4. Hovered / Selected / Lasso Multi-Selected Precision Target Brackets
			const isMultiSelected = multiSelectedIds ? multiSelectedIds.has(node.id) : false;
			if (isHovered || isMultiSelected) {
				ctx.globalAlpha = finalAlpha * 0.92;
				ctx.strokeStyle = isMultiSelected && !isHovered ? theme.accent : theme.pulseColor;
				ctx.lineWidth = 1.5;
				ctx.beginPath();
				ctx.arc(sx, sy, sr + 5, 0, Math.PI * 2);
				ctx.stroke();
			}

			// 5. Node Core Geometry
			ctx.globalAlpha = finalAlpha;
			if (node.kind === 'unresolved') {
				ctx.strokeStyle = rgba(theme.nodeUnresolved, 0.85);
				ctx.lineWidth = 1.2;
				ctx.setLineDash([2.5, 2.5]);
				ctx.beginPath();
				ctx.arc(sx, sy, sr, 0, Math.PI * 2);
				ctx.stroke();
				ctx.setLineDash([]);
			} else if (node.kind === 'tag') {
				const d = sr * 1.2;
				ctx.fillStyle = mixColors(nodeColor, '#ffffff', 0.25);
				ctx.strokeStyle = rgba('#ffffff', 0.7);
				ctx.lineWidth = 1;
				ctx.beginPath();
				ctx.moveTo(sx, sy - d);
				ctx.lineTo(sx + d, sy);
				ctx.lineTo(sx, sy + d);
				ctx.lineTo(sx - d, sy);
				ctx.closePath();
				ctx.fill();
				ctx.stroke();
			} else {
				const shape = settings.customNodeShapes ? node.shape : 'orb';

				if (shape === 'hex') {
					const hr = sr * 1.18;
					ctx.fillStyle = nodeColor;
					ctx.beginPath();
					for (let k = 0; k < 6; k++) {
						const ang = (k / 6) * Math.PI * 2 - Math.PI / 6;
						const hx = sx + Math.cos(ang) * hr;
						const hy = sy + Math.sin(ang) * hr;
						if (k === 0) ctx.moveTo(hx, hy);
						else ctx.lineTo(hx, hy);
					}
					ctx.closePath();
					ctx.fill();
					ctx.strokeStyle = mixColors(nodeColor, '#ffffff', 0.45);
					ctx.lineWidth = 1;
					ctx.stroke();

					if (sr > 2.6) {
						ctx.fillStyle = mixColors(nodeColor, '#ffffff', theme.isLight ? 0.25 : 0.72);
						ctx.beginPath();
						ctx.arc(sx, sy, sr * 0.4, 0, Math.PI * 2);
						ctx.fill();
					}
				} else if (shape === 'ring') {
					ctx.strokeStyle = nodeColor;
					ctx.lineWidth = Math.max(1.5, sr * 0.38);
					ctx.beginPath();
					ctx.arc(sx, sy, sr * 0.85, 0, Math.PI * 2);
					ctx.stroke();

					ctx.fillStyle = mixColors(nodeColor, '#ffffff', theme.isLight ? 0.25 : 0.65);
					ctx.beginPath();
					ctx.arc(sx, sy, Math.max(1.2, sr * 0.32), 0, Math.PI * 2);
					ctx.fill();
				} else {
					ctx.fillStyle = nodeColor;
					ctx.beginPath();
					ctx.arc(sx, sy, sr, 0, Math.PI * 2);
					ctx.fill();

					if (sr > 2.6) {
						ctx.fillStyle = mixColors(nodeColor, '#ffffff', theme.isLight ? 0.25 : 0.68);
						ctx.beginPath();
						ctx.arc(sx, sy, sr * 0.44, 0, Math.PI * 2);
						ctx.fill();
					}
				}

				if (node.pinned) {
					ctx.strokeStyle = rgba('#ffffff', 0.85);
					ctx.lineWidth = 1.2;
					ctx.beginPath();
					ctx.arc(sx, sy, sr + 2.4, 0, Math.PI * 2);
					ctx.stroke();
				}
			}

			// 6. Shockwave Ripples
			for (const r of this.ripples) {
				if (r.nodeId !== node.id) continue;
				const prog = (timeMs - r.startMs) / r.durationMs;
				const ease = 1 - Math.pow(1 - prog, 3);
				const waveR = sr + ease * 42;
				ctx.globalAlpha = (1 - prog) * 0.8 * depthAlpha;
				ctx.strokeStyle = r.color;
				ctx.lineWidth = 1.6 * (1 - prog * 0.5);
				ctx.beginPath();
				ctx.arc(sx, sy, waveR, 0, Math.PI * 2);
				ctx.stroke();
			}

			ctx.restore();
		}
	}

	private drawLabels(
		ctx: CanvasRenderingContext2D,
		data: GraphData,
		camera: CameraState,
		settings: AstraGraphSettings,
		theme: ThemePalette,
		width: number,
		height: number,
		is3d: boolean,
		focusNodeId: string | null,
		hop1Ids: Set<string> | null,
		hop2Ids: Set<string> | null,
		hoveredClusterTag: string | null,
		pathNodeIds: Set<string> | null,
	): void {
		ctx.save();
		ctx.textAlign = 'center';
		ctx.textBaseline = 'top';

		// Cluster centroid labels (skip if a dedicated #tag hub node is already shown for that tag)
		if (settings.showClusterLabels && settings.showClusterNebulae) {
			ctx.font = '600 10px var(--font-monospace, ui-monospace, monospace)';
			for (const c of data.clusters) {
				if (c.nodeIds.length < 2) continue;
				if (data.nodeMap.has(`tag:${c.tag}`)) continue;
				const proj = this.projectWorldPoint(
					c.cx,
					c.cy,
					c.cz,
					camera,
					width,
					height,
					is3d,
					settings.fov3d,
				);
				if (!proj.visible) continue;
				const screenR = c.radius * proj.scale;
				if (screenR < 34 && hoveredClusterTag !== c.tag) continue;

				const labelY = proj.sy - screenR * 0.88 - 14;
				const isHit = hoveredClusterTag === c.tag;
				ctx.globalAlpha = isHit ? 0.95 : focusNodeId ? 0.22 : 0.65;
				ctx.fillStyle = c.color;
				ctx.fillText(`${c.tag.toUpperCase()} · ${c.nodeIds.length}`, proj.sx, labelY);
			}
		}

		// Node labels with priority-ordered screen-space collision avoidance
		interface LabelCandidate {
			item: ProjectedNode;
			priority: number;
			alpha: number;
			fontSize: number;
			bold: boolean;
		}
		const candidates: LabelCandidate[] = [];

		for (const item of this.lastProjected) {
			if (!item.visible) continue;
			const { node, scale, depthAlpha } = item;

			const isHovered = focusNodeId === node.id;
			const isHop1 = hop1Ids ? hop1Ids.has(node.id) : false;
			const isHop2 = hop2Ids ? hop2Ids.has(node.id) : false;
			const isPathNode = pathNodeIds ? pathNodeIds.has(node.id) : false;
			const isActiveAlways = node.isActive && settings.alwaysShowActiveLabel;
			const isClusterHit =
				hoveredClusterTag !== null &&
				(node.primaryTag === hoveredClusterTag || node.tags.includes(hoveredClusterTag));

			const zoomMetric = is3d ? scale : camera.zoom;
			const fadeStart = settings.labelFadeZoom;
			let baseAlpha = 0;

			if (isHovered || isHop1 || isActiveAlways || isClusterHit || isPathNode) {
				baseAlpha = 1;
			} else if (isHop2) {
				baseAlpha = 0.55;
			} else if (zoomMetric >= fadeStart) {
				baseAlpha = Math.min(1, (zoomMetric - fadeStart) / 0.45 + 0.25);
			} else if (node.degree >= 6 && zoomMetric >= fadeStart * 0.55) {
				baseAlpha = 0.55;
			}

			if (pathNodeIds && !isPathNode) {
				baseAlpha *= 0.14;
			} else if (focusNodeId && !isHop1 && !isHop2) {
				baseAlpha *= 0.14;
			}

			const alpha = baseAlpha * depthAlpha;
			if (alpha <= 0.04) continue;

			const priority =
				(isHovered ? 1000 : 0) +
				(isPathNode ? 700 : 0) +
				(node.isActive ? 500 : 0) +
				(isHop1 ? 300 : 0) +
				(isClusterHit ? 200 : 0) +
				(node.kind === 'tag' ? 120 : 0) +
				node.degree * 6;

			const fontSize = Math.round(
				Math.max(10, Math.min(14, (isHovered || isPathNode ? 13 : 11.5) * Math.pow(Math.max(0.65, scale), 0.2))),
			);
			candidates.push({
				item,
				priority,
				alpha,
				fontSize,
				bold: isHovered || node.isActive || isPathNode,
			});
		}

		candidates.sort((a, b) => b.priority - a.priority);
		const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

		for (const c of candidates) {
			const { node, sx, sy, sr } = c.item;
			const labelText = node.label;
			const ly = sy + sr + 6;
			ctx.font = `${c.bold ? '600' : '400'} ${c.fontSize}px var(--font-interface, system-ui, sans-serif)`;

			if (settings.avoidLabelOverlap && c.priority < 900) {
				const textW = Math.min(180, ctx.measureText(labelText).width + 10);
				const x1 = sx - textW * 0.5;
				const x2 = sx + textW * 0.5;
				const y1 = ly - 2;
				const y2 = ly + c.fontSize + 4;

				let overlaps = false;
				for (const box of placedBoxes) {
					if (x1 < box.x2 && x2 > box.x1 && y1 < box.y2 && y2 > box.y1) {
						overlaps = true;
						break;
					}
				}
				if (overlaps) continue;
				placedBoxes.push({ x1, y1, x2, y2 });
			}

			ctx.globalAlpha = c.alpha;
			ctx.lineWidth = 3;
			ctx.strokeStyle = theme.isLight ? 'rgba(255,255,255,0.85)' : 'rgba(4,7,15,0.82)';
			ctx.strokeText(labelText, sx, ly);

			ctx.fillStyle = c.bold ? theme.labelColor : rgba(theme.labelColor, 0.9);
			ctx.fillText(labelText, sx, ly);
		}

		ctx.restore();
	}

	private drawInteractionOverlays(
		ctx: CanvasRenderingContext2D,
		theme: ThemePalette,
		dragLink: DragLinkPreview | null,
		lassoRect: LassoSelectionRect | null,
	): void {
		if (dragLink) {
			const src = this.projectedMap.get(dragLink.sourceNodeId);
			if (src) {
				const tgt = dragLink.targetNodeId ? this.projectedMap.get(dragLink.targetNodeId) : null;
				const tx = tgt ? tgt.sx : dragLink.cursorX;
				const ty = tgt ? tgt.sy : dragLink.cursorY;

				ctx.save();
				ctx.strokeStyle = tgt ? theme.nodeActive : theme.accent;
				ctx.lineWidth = tgt ? 2.4 : 1.8;
				ctx.setLineDash(tgt ? [] : [6, 4]);
				ctx.beginPath();
				ctx.moveTo(src.sx, src.sy);
				ctx.lineTo(tx, ty);
				ctx.stroke();
				ctx.setLineDash([]);

				ctx.fillStyle = tgt ? theme.nodeActive : theme.pulseColor;
				ctx.beginPath();
				ctx.arc(tx, ty, tgt ? tgt.sr + 6 : 4, 0, Math.PI * 2);
				ctx.stroke();
				ctx.restore();
			}
		}

		if (lassoRect) {
			const x = Math.min(lassoRect.x1, lassoRect.x2);
			const y = Math.min(lassoRect.y1, lassoRect.y2);
			const w = Math.abs(lassoRect.x2 - lassoRect.x1);
			const h = Math.abs(lassoRect.y2 - lassoRect.y1);
			if (w > 2 && h > 2) {
				ctx.save();
				ctx.fillStyle = rgba(theme.accent, 0.08);
				ctx.strokeStyle = rgba(theme.accent, 0.72);
				ctx.lineWidth = 1.2;
				ctx.setLineDash([5, 4]);
				ctx.fillRect(x, y, w, h);
				ctx.strokeRect(x, y, w, h);
				ctx.setLineDash([]);
				ctx.restore();
			}
		}
	}
}
