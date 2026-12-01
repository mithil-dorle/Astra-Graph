/**
 * Obsidian ItemView hosting the interactive futuristic 2D/3D graph canvas,
 * ResizeObserver lifecycle, pointer/keyboard interactions, vault sync, and timeline replay.
 */
import {
	ItemView,
	Keymap,
	Menu,
	Notice,
	ViewStateResult,
	WorkspaceLeaf,
	debounce,
} from 'obsidian';
import {
	SuggestedMention,
	addTagToNoteInVault,
	createNoteInVault,
	detectUnlinkedMentions,
	linkNotesInVault,
} from '../graph/analysis';
import { buildGraphData, findShortestPath } from '../graph/data';
import { disperseNodesZ, stepPhysics } from '../graph/physics';
import { FuturisticGraphRenderer } from '../graph/renderer';
import { resolveTheme } from '../graph/themes';
import { VIEW_TYPE_LUMEN_GRAPH } from '../settings';
import {
	LumenGraphSettings,
	CameraState,
	DragLinkPreview,
	GraphData,
	GraphDimension,
	GraphNode,
	GraphScope,
	GraphViewFilterState,
	GraphViewPreset,
	LassoSelectionRect,
	ThemePalette,
} from '../types';
import { GraphControlsHud, PreviewHeadingItem } from './controlsHud';

export interface GraphPluginHost {
	settings: LumenGraphSettings;
	updateSettings: (patch: Partial<LumenGraphSettings>) => Promise<void>;
	openPluginSettings: () => void;
}

interface PersistedGraphState extends Record<string, unknown> {
	scope?: GraphScope;
	dimension?: GraphDimension;
	localDepth?: number;
	localAnchorPath?: string | null;
}

/** Main graph view pane handling 2D/3D rendering, physics ticks, and user interactions. */
export class FuturisticGraphView extends ItemView {
	private host: GraphPluginHost;
	private canvasEl!: HTMLCanvasElement;
	private ctx: CanvasRenderingContext2D | null = null;
	private hud!: GraphControlsHud;
	private renderer = new FuturisticGraphRenderer();
	private resizeObserver: ResizeObserver | null = null;

	private dimension: GraphDimension;
	private filter: GraphViewFilterState;
	private theme: ThemePalette;
	private graphData: GraphData = {
		nodes: [],
		edges: [],
		nodeMap: new Map(),
		clusters: [],
		activeFilePath: null,
	};

	private camera: CameraState = {
		panX: 0,
		panY: 0,
		zoom: 1,
		targetPanX: 0,
		targetPanY: 0,
		targetZoom: 1,
		yaw: 0.45,
		pitch: 0.28,
		distance: 620,
		targetDistance: 620,
		targetX: 0,
		targetY: 0,
		targetZ: 0,
		goalTargetX: 0,
		goalTargetY: 0,
		goalTargetZ: 0,
		vyaw: 0,
		vpitch: 0,
		vdistance: 0,
	};

	private width = 0;
	private height = 0;
	private dpr = 1;
	private hasRealSize = false;
	private userAdjustedCamera = false;
	private rafId: number | null = null;
	private physicsPaused = false;

	private hoveredNodeId: string | null = null;
	private hoveredClusterTag: string | null = null;
	private selectedNodeId: string | null = null;
	private multiSelectedIds = new Set<string>();
	private hoverPreviewTimer: number | null = null;
	private activePreviewHeadings: PreviewHeadingItem[] | null = null;
	private hoverScreenX = 0;
	private hoverScreenY = 0;

	// Live save boost, suggested unlinked mentions, and orphan sweep
	private recentSaveMap = new Map<string, number>();
	private suggestedMentions: SuggestedMention[] = [];
	private orphanSweepIndex = 0;

	// Drag-to-link & Lasso box selection
	private dragLink: DragLinkPreview | null = null;
	private lassoRect: LassoSelectionRect | null = null;

	// Shortest path state
	private pathStartNodeId: string | null = null;
	private pathEndNodeId: string | null = null;
	private pathNodeIds: Set<string> | null = null;
	private pathEdgeIds: Set<string> | null = null;

	// Vault growth timeline replay state
	private replayActive = false;
	private replayPlaying = false;
	private replayTimestamps: number[] = [];
	private replayIndex = 0;
	private replayTimerMs = 0;

	private pointerMode: 'none' | 'node' | 'pan' | 'orbit' | 'link' | 'lasso' = 'none';
	private draggedNodeId: string | null = null;
	private lastPointerX = 0;
	private lastPointerY = 0;
	private pointerMovedDist = 0;

	private debouncedRebuild = debounce(
		() => {
			this.rebuildGraph(true);
		},
		180,
		true,
	);

	constructor(leaf: WorkspaceLeaf, host: GraphPluginHost, initialScope: GraphScope = 'global') {
		super(leaf);
		this.host = host;
		this.navigation = false;
		this.dimension = host.settings.defaultDimension;
		this.theme = resolveTheme(host.settings);
		this.filter = {
			searchQuery: '',
			scope: initialScope,
			localDepth: host.settings.defaultLocalDepth,
			showOrphans: host.settings.showOrphans,
			showUnresolved: host.settings.showUnresolved,
			showTagNodes: host.settings.showTagNodes,
			activeTagFilter: null,
			followActiveNote: host.settings.followActiveNote,
			localAnchorPath: this.app.workspace.getActiveFile()?.path ?? null,
			timelineCutoff: null,
		};
	}

	getViewType(): string {
		return VIEW_TYPE_LUMEN_GRAPH;
	}

	getDisplayText(): string {
		return this.filter.scope === 'local' ? 'Lumen-Graph local' : 'Lumen-Graph';
	}

	getIcon(): string {
		return 'orbit';
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		if (state && typeof state === 'object') {
			const s = state as PersistedGraphState;
			if (s.scope === 'global' || s.scope === 'local') {
				this.filter.scope = s.scope;
			}
			if (s.dimension === '2d' || s.dimension === '3d') {
				this.dimension = s.dimension;
			}
			if (typeof s.localDepth === 'number') {
				this.filter.localDepth = Math.max(1, Math.min(3, s.localDepth));
			}
			if (typeof s.localAnchorPath === 'string' || s.localAnchorPath === null) {
				this.filter.localAnchorPath = s.localAnchorPath;
			}
		}
		await super.setState(state, result);
		if (this.hud) {
			this.hud.syncState(this.filter, this.host.settings, this.dimension, this.physicsPaused);
			this.rebuildGraph(false);
			this.resetAndFitCamera();
		}
	}

	getState(): PersistedGraphState {
		return {
			scope: this.filter.scope,
			dimension: this.dimension,
			localDepth: this.filter.localDepth,
			localAnchorPath: this.filter.localAnchorPath,
		};
	}

	onOpen(): Promise<void> {
		const container = this.contentEl;
		container.empty();
		container.addClass('ag-graph-container');
		container.setAttribute('tabindex', '0');

		this.canvasEl = container.createEl('canvas', { cls: 'ag-graph-canvas' });
		this.ctx = this.canvasEl.getContext('2d', { alpha: false });

		this.hud = new GraphControlsHud(
			container,
			{
				onDimensionChange: (dim) => this.setDimension(dim),
				onFilterChange: (patch) => {
					Object.assign(this.filter, patch);
					this.hud.syncState(this.filter, this.host.settings, this.dimension, this.physicsPaused);
					this.rebuildGraph(true);
					this.app.workspace.requestSaveLayout();
				},
				onSettingsPatch: (patch) => {
					void this.host.updateSettings(patch);
				},
				onTogglePause: () => this.togglePause(),
				onResetCamera: () => this.resetAndFitCamera(),
				onClusterHover: (tag) => {
					this.hoveredClusterTag = tag;
				},
				onOpenPluginSettings: () => this.host.openPluginSettings(),
				onFlyToQuery: (query) => this.flyToQuery(query),
				onClearPath: () => this.clearPath(),
				onStartReplay: () => this.startReplay(),
				onReplayTogglePlay: () => {
					this.replayPlaying = !this.replayPlaying;
					this.syncReplayHud();
				},
				onReplaySeek: (progress) => this.seekReplay(progress),
				onReplayStop: () => this.stopReplay(),
				onExportPng: () => this.exportPng(),
				onUnpinAll: () => this.unpinAllNodes(),
				onSweepOrphans: () => this.sweepOrphans(),
				onCreateNoteQuick: () => void this.createQuickNote(this.filter.activeTagFilter),
				onSavePreset: () => this.saveCurrentPreset(),
				onApplyPreset: (preset) => this.applyPreset(preset),
				onDeletePreset: (id) => this.deletePreset(id),
				onInspectorOpenNote: (node) => {
					void this.app.workspace.openLinkText(
						node.kind === 'note' ? node.path : node.label,
						'',
						false,
					);
				},
				onInspectorSplitOpen: (node) => {
					void this.openNodeInCompanionSplit(node);
				},
				onInspectorOpenHeading: (node, headingText) => {
					if (node.kind === 'note') {
						void this.app.workspace.openLinkText(
							`${node.path}#${headingText}`,
							'',
							'split',
						);
					}
				},
				onInspectorLocalGraph: (node) => {
					if (node.kind === 'note') {
						this.setScope('local', node.path);
					}
				},
				onInspectorTracePath: (node) => {
					this.handlePathNodePick(node);
				},
				onInspectorSelectNeighbor: (node) => {
					this.flyToNode(node);
					this.inspectNode(node);
				},
				onInspectorClose: () => {
					this.hud.updateInspector(null);
				},
			},
			this.filter,
			this.host.settings,
			this.dimension,
		);

		this.theme = resolveTheme(this.host.settings);
		this.hud.applyThemeVariables(this.theme);

		this.setupResizeObserver();
		this.registerInteractionEvents();
		this.registerVaultEvents();

		this.rebuildGraph(false);
		this.resetAndFitCamera();
		this.startLoop();

		return Promise.resolve();
	}

	onClose(): Promise<void> {
		this.clearHoverPreview();
		if (this.rafId !== null) {
			window.cancelAnimationFrame(this.rafId);
			this.rafId = null;
		}
		if (this.resizeObserver) {
			this.resizeObserver.disconnect();
			this.resizeObserver = null;
		}
		this.renderer.clearCache();
		this.contentEl.empty();
		return Promise.resolve();
	}

	onSettingsUpdated(): void {
		this.theme = resolveTheme(this.host.settings);
		this.renderer.clearCache();
		if (this.hud) {
			this.hud.applyThemeVariables(this.theme);
			this.hud.syncState(this.filter, this.host.settings, this.dimension, this.physicsPaused);
		}
		this.rebuildGraph(true);
	}

	setDimension(dim: GraphDimension): void {
		if (this.dimension === dim) return;
		this.dimension = dim;
		if (dim === '3d') {
			disperseNodesZ(this.graphData.nodes);
		}
		this.hud.syncState(this.filter, this.host.settings, this.dimension, this.physicsPaused);
		this.hud.updateTelemetry(this.graphData, this.dimension, this.filter);
		this.app.workspace.requestSaveLayout();
	}

	toggleDimension(): void {
		this.setDimension(this.dimension === '2d' ? '3d' : '2d');
	}

	setScope(scope: GraphScope, anchorPath?: string): void {
		this.filter.scope = scope;
		if (anchorPath) {
			this.filter.localAnchorPath = anchorPath;
		}
		this.hud.syncState(this.filter, this.host.settings, this.dimension, this.physicsPaused);
		this.rebuildGraph(true);
		this.resetAndFitCamera();
		this.app.workspace.requestSaveLayout();
	}

	togglePause(): void {
		this.physicsPaused = !this.physicsPaused;
		this.hud.syncState(this.filter, this.host.settings, this.dimension, this.physicsPaused);
	}

	private setupResizeObserver(): void {
		const updateSize = () => {
			const rect = this.contentEl.getBoundingClientRect();
			const rawW = Math.floor(rect.width);
			const rawH = Math.floor(rect.height);
			const hadReal = this.hasRealSize;
			if (rawW >= 40 && rawH >= 40) {
				this.hasRealSize = true;
			}
			const w = rawW >= 40 ? rawW : Math.max(200, this.width);
			const h = rawH >= 40 ? rawH : Math.max(200, this.height);
			const dpr = Math.min(2, window.devicePixelRatio || 1);
			if (w !== this.width || h !== this.height || dpr !== this.dpr) {
				this.width = w;
				this.height = h;
				this.dpr = dpr;
				this.canvasEl.width = Math.floor(w * dpr);
				this.canvasEl.height = Math.floor(h * dpr);
				this.contentEl.classList.toggle('is-compact', w < 440);
				this.contentEl.classList.toggle('is-short', h < 360);
				if ((!hadReal && this.hasRealSize) || !this.userAdjustedCamera) {
					this.resetAndFitCamera();
				}
				if (this.ctx) {
					this.renderCurrentFrame(performance.now());
				}
			}
		};

		updateSize();
		this.resizeObserver = new ResizeObserver(() => updateSize());
		this.resizeObserver.observe(this.contentEl);
	}

	private registerVaultEvents(): void {
		this.registerEvent(
			this.app.metadataCache.on('resolved', () => {
				this.debouncedRebuild();
			}),
		);
		this.registerEvent(
			this.app.vault.on('create', () => {
				this.debouncedRebuild();
			}),
		);
		this.registerEvent(
			this.app.vault.on('delete', () => {
				this.debouncedRebuild();
			}),
		);
		this.registerEvent(
			this.app.vault.on('rename', () => {
				this.debouncedRebuild();
			}),
		);
		this.registerEvent(
			this.app.vault.on('modify', (file) => {
				const node = this.graphData.nodeMap.get(file.path);
				if (node) {
					this.renderer.triggerRipple(node.id, this.theme.nodeActive, 1000);
					this.recentSaveMap.set(node.id, performance.now() + 1400);
				}
			}),
		);
		this.registerEvent(
			this.app.workspace.on('active-leaf-change', () => {
				const active = this.app.workspace.getActiveFile();
				if (active) {
					if (this.filter.scope === 'local' && this.filter.followActiveNote) {
						this.filter.localAnchorPath = active.path;
						this.debouncedRebuild();
					} else {
						for (const node of this.graphData.nodes) {
							node.isActive = node.path === active.path && node.kind === 'note';
						}
					}
				}
			}),
		);
		this.registerEvent(
			this.app.workspace.on('css-change', () => {
				if (this.host.settings.theme === 'obsidian-adaptive') {
					this.theme = resolveTheme(this.host.settings);
					this.renderer.clearCache();
					this.hud.applyThemeVariables(this.theme);
					this.rebuildGraph(true);
				}
			}),
		);
	}

	private registerInteractionEvents(): void {
		this.registerDomEvent(this.canvasEl, 'pointerdown', (evt: PointerEvent) => {
			this.contentEl.focus({ preventScroll: true });
			const { sx, sy } = this.toCanvasCoords(evt);
			this.lastPointerX = sx;
			this.lastPointerY = sy;
			this.pointerMovedDist = 0;

			if (evt.button === 2) {
				this.pointerMode = this.dimension === '3d' ? 'pan' : 'none';
				return;
			}

			this.clearHoverPreview();
			const hit = this.renderer.hitTestNode(sx, sy);
			if (hit) {
				if (Keymap.isModEvent(evt) && evt.shiftKey && hit.kind === 'note') {
					this.pointerMode = 'link';
					this.dragLink = {
						sourceNodeId: hit.id,
						cursorX: sx,
						cursorY: sy,
						targetNodeId: null,
					};
				} else {
					this.pointerMode = 'node';
					this.draggedNodeId = hit.id;
				}
			} else if (evt.shiftKey) {
				this.pointerMode = 'lasso';
				this.lassoRect = { x1: sx, y1: sy, x2: sx, y2: sy };
			} else if (this.dimension === '3d') {
				this.pointerMode = 'orbit';
				this.camera.vyaw = 0;
				this.camera.vpitch = 0;
			} else {
				this.pointerMode = 'pan';
			}

			try {
				this.canvasEl.setPointerCapture(evt.pointerId);
			} catch {
				// Ignore synthetic pointer events
			}
		});

		this.registerDomEvent(this.canvasEl, 'pointermove', (evt: PointerEvent) => {
			const { sx, sy } = this.toCanvasCoords(evt);
			const dx = sx - this.lastPointerX;
			const dy = sy - this.lastPointerY;
			this.pointerMovedDist += Math.hypot(dx, dy);
			this.lastPointerX = sx;
			this.lastPointerY = sy;

			if (this.pointerMode === 'link' && this.dragLink) {
				this.dragLink.cursorX = sx;
				this.dragLink.cursorY = sy;
				const targetHit = this.renderer.hitTestNode(sx, sy);
				this.dragLink.targetNodeId =
					targetHit && targetHit.id !== this.dragLink.sourceNodeId ? targetHit.id : null;
				return;
			}

			if (this.pointerMode === 'lasso' && this.lassoRect) {
				this.lassoRect.x2 = sx;
				this.lassoRect.y2 = sy;
				return;
			}

			if (this.pointerMode === 'node' && this.draggedNodeId) {
				const node = this.graphData.nodeMap.get(this.draggedNodeId);
				if (node) {
					const moveIds =
						this.multiSelectedIds.has(node.id) && this.multiSelectedIds.size > 1
							? Array.from(this.multiSelectedIds)
							: [node.id];

					let wdx = 0;
					let wdy = 0;
					let wdz = 0;
					if (this.dimension === '2d') {
						wdx = dx / this.camera.zoom;
						wdy = dy / this.camera.zoom;
					} else {
						const proj = this.renderer.getProjectedNode(node.id);
						const depth = proj ? proj.depth : this.camera.distance;
						const delta = this.renderer.screenDeltaToWorld3D(
							dx,
							dy,
							depth,
							this.camera,
							this.host.settings.fov3d,
						);
						wdx = delta.dx;
						wdy = delta.dy;
						wdz = delta.dz;
					}

					for (const id of moveIds) {
						const mNode = this.graphData.nodeMap.get(id);
						if (!mNode) continue;
						mNode.x += wdx;
						mNode.y += wdy;
						mNode.z += wdz;
						mNode.vx = 0;
						mNode.vy = 0;
						mNode.vz = 0;
					}
					this.updateHoverTooltipForNode(node, sx, sy);
				}
				return;
			}

			if (this.pointerMode === 'pan') {
				this.userAdjustedCamera = true;
				if (this.dimension === '2d') {
					this.camera.panX -= dx / this.camera.zoom;
					this.camera.panY -= dy / this.camera.zoom;
					this.camera.targetPanX = this.camera.panX;
					this.camera.targetPanY = this.camera.panY;
				} else {
					const projDelta = this.renderer.screenDeltaToWorld3D(
						-dx,
						-dy,
						this.camera.distance,
						this.camera,
						this.host.settings.fov3d,
					);
					this.camera.targetX += projDelta.dx;
					this.camera.targetY += projDelta.dy;
					this.camera.targetZ += projDelta.dz;
					this.camera.goalTargetX = this.camera.targetX;
					this.camera.goalTargetY = this.camera.targetY;
					this.camera.goalTargetZ = this.camera.targetZ;
				}
				return;
			}

			if (this.pointerMode === 'orbit') {
				this.userAdjustedCamera = true;
				const sensitivity = 0.0058;
				this.camera.yaw -= dx * sensitivity;
				this.camera.pitch = Math.max(
					-1.42,
					Math.min(1.42, this.camera.pitch + dy * sensitivity),
				);
				this.camera.vyaw = -dx * sensitivity * 0.35;
				this.camera.vpitch = dy * sensitivity * 0.35;
				return;
			}

			const hit = this.renderer.hitTestNode(sx, sy);
			const nextHoverId = hit ? hit.id : null;
			this.hoverScreenX = sx;
			this.hoverScreenY = sy;

			if (nextHoverId !== this.hoveredNodeId) {
				this.clearHoverPreview();
				this.hoveredNodeId = nextHoverId;
				this.canvasEl.style.cursor = hit ? 'pointer' : 'grab';
				if (hit) {
					if (this.host.settings.enableHoverPreview) {
						this.scheduleHoverPreview(hit);
					}
					this.updateHoverTooltipForNode(hit, sx, sy);
				} else {
					this.hud.updateTooltip(null, 0, 0, this.width, this.height);
				}
			} else if (hit) {
				this.updateHoverTooltipForNode(hit, sx, sy);
			} else {
				this.hud.updateTooltip(null, 0, 0, this.width, this.height);
			}
		});

		this.registerDomEvent(this.canvasEl, 'pointerup', (evt: PointerEvent) => {
			if (this.pointerMode === 'link' && this.dragLink) {
				const srcNode = this.graphData.nodeMap.get(this.dragLink.sourceNodeId);
				const dstNode = this.dragLink.targetNodeId
					? this.graphData.nodeMap.get(this.dragLink.targetNodeId)
					: null;
				this.dragLink = null;
				this.pointerMode = 'none';
				if (srcNode && dstNode) {
					void this.completeDragLink(srcNode, dstNode);
				}
				return;
			}

			if (this.pointerMode === 'lasso' && this.lassoRect) {
				const ids = this.renderer.getNodesInScreenRect(
					this.lassoRect.x1,
					this.lassoRect.y1,
					this.lassoRect.x2,
					this.lassoRect.y2,
				);
				this.lassoRect = null;
				this.pointerMode = 'none';
				if (ids.length > 0) {
					this.multiSelectedIds = new Set(ids);
					this.selectedNodeId = ids[0] ?? null;
					new Notice(`Selected ${ids.length} nodes`);
				} else {
					this.multiSelectedIds.clear();
				}
				return;
			}

			const wasNodeDrag = this.pointerMode === 'node' && this.draggedNodeId !== null;
			const wasBackgroundClick =
				(this.pointerMode === 'pan' || this.pointerMode === 'orbit') &&
				this.pointerMovedDist < 6;
			const draggedNode =
				wasNodeDrag && this.draggedNodeId
					? this.graphData.nodeMap.get(this.draggedNodeId) ?? null
					: null;
			const clickedNode =
				draggedNode && this.pointerMovedDist < 6 ? draggedNode : null;

			this.pointerMode = 'none';
			this.draggedNodeId = null;

			try {
				if (this.canvasEl.hasPointerCapture(evt.pointerId)) {
					this.canvasEl.releasePointerCapture(evt.pointerId);
				}
			} catch {
				// Ignore
			}

			if (clickedNode && evt.button === 0) {
				void this.handleNodeClick(clickedNode, evt);
			} else if (draggedNode && this.pointerMovedDist >= 10 && draggedNode.kind === 'note') {
				// Support dragging a note onto a #tag diamond node to apply that tag
				const { sx, sy } = this.toCanvasCoords(evt);
				const dropTarget = this.findTagNodeNearScreen(sx, sy, draggedNode.id);
				if (dropTarget && draggedNode.file) {
					void addTagToNoteInVault(this.app, draggedNode.file, dropTarget.label).then(
						() => {
							this.renderer.triggerRipple(dropTarget.id, dropTarget.color, 900);
							new Notice(`Tagged ${draggedNode.label} with ${dropTarget.label}`);
						},
					);
				}
			} else if (wasBackgroundClick && evt.button === 0) {
				const { sx, sy } = this.toCanvasCoords(evt);
				const suggested = this.host.settings.showUnlinkedMentions
					? this.renderer.hitTestSuggestedEdge(sx, sy, this.graphData.edges)
					: null;
				if (suggested && suggested.source.file) {
					void linkNotesInVault(
						this.app,
						suggested.source.file,
						suggested.target.label,
					).then(() => {
						this.renderer.triggerRipple(
							suggested.targetId,
							this.theme.nodeActive,
							900,
						);
						new Notice(`Linked ${suggested.source.label} → ${suggested.target.label}`);
					});
					return;
				}
				this.selectedNodeId = null;
				this.multiSelectedIds.clear();
			}
		});

		this.registerDomEvent(this.canvasEl, 'pointerleave', () => {
			if (this.pointerMode === 'none') {
				this.hoveredNodeId = null;
				this.clearHoverPreview();
				this.hud.updateTooltip(null, 0, 0, this.width, this.height);
			}
		});

		this.registerDomEvent(
			this.canvasEl,
			'wheel',
			(evt: WheelEvent) => {
				evt.preventDefault();
				this.userAdjustedCamera = true;
				const { sx, sy } = this.toCanvasCoords(evt);
				const factor = Math.exp(-evt.deltaY * 0.0011);

				if (this.dimension === '2d') {
					const before = this.renderer.screenToWorld2D(
						sx,
						sy,
						this.camera,
						this.width,
						this.height,
					);
					const nextZoom = Math.max(0.12, Math.min(5.0, this.camera.targetZoom * factor));
					this.camera.targetZoom = nextZoom;
					this.camera.zoom = nextZoom;
					const after = this.renderer.screenToWorld2D(
						sx,
						sy,
						this.camera,
						this.width,
						this.height,
					);
					this.camera.panX += before.x - after.x;
					this.camera.panY += before.y - after.y;
					this.camera.targetPanX = this.camera.panX;
					this.camera.targetPanY = this.camera.panY;
				} else {
					const nextDist = Math.max(140, Math.min(2600, this.camera.distance / factor));
					this.camera.vdistance = (nextDist - this.camera.distance) * 0.35;
					this.camera.distance = nextDist;
					this.camera.targetDistance = nextDist;
				}
			},
			{ passive: false },
		);

		this.registerDomEvent(this.canvasEl, 'dblclick', (evt: MouseEvent) => {
			const { sx, sy } = this.toCanvasCoords(evt);
			const hit = this.renderer.hitTestNode(sx, sy);
			if (hit) {
				hit.pinned = !hit.pinned;
				this.renderer.triggerRipple(hit.id, hit.color);
				new Notice(hit.pinned ? `Pinned ${hit.label}` : `Unpinned ${hit.label}`);
				return;
			}
			this.resetAndFitCamera();
		});

		this.registerDomEvent(this.canvasEl, 'contextmenu', (evt: MouseEvent) => {
			if (this.pointerMovedDist > 6) return;
			const { sx, sy } = this.toCanvasCoords(evt);
			const hit = this.renderer.hitTestNode(sx, sy);
			evt.preventDefault();
			if (hit) {
				this.showNodeContextMenu(hit, evt);
			} else {
				this.showBackgroundContextMenu(evt);
			}
		});

		this.registerDomEvent(this.contentEl, 'keydown', (evt: KeyboardEvent) => {
			const target = evt.target as HTMLElement | null;
			if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
				if (evt.key === 'Escape') {
					target.blur();
					this.contentEl.focus();
				}
				return;
			}

			if (evt.key === ' ') {
				evt.preventDefault();
				this.togglePause();
			} else if (evt.key === '3') {
				this.toggleDimension();
			} else if (evt.key === 'r' || evt.key === 'R' || evt.key === 'f' || evt.key === 'F') {
				this.resetAndFitCamera();
			} else if (evt.key === '/') {
				evt.preventDefault();
				this.hud.focusSearch();
			} else if (evt.key === '?') {
				evt.preventDefault();
				this.hud.toggleHotkeys();
			} else if (evt.key === 'i' || evt.key === 'I') {
				const targetId = this.hoveredNodeId ?? this.selectedNodeId;
				const node = targetId ? this.graphData.nodeMap.get(targetId) : null;
				if (node) {
					this.inspectNode(node);
				}
			} else if (evt.key === 'o' || evt.key === 'O') {
				const targetId = this.selectedNodeId ?? this.hoveredNodeId;
				const node = targetId ? this.graphData.nodeMap.get(targetId) : null;
				if (node) {
					void this.openNodeInCompanionSplit(node);
				}
			} else if (evt.key === 'n' || evt.key === 'N') {
				void this.createQuickNote(this.filter.activeTagFilter);
			} else if (evt.key === 's' || evt.key === 'S') {
				this.sweepOrphans();
			} else if (evt.key === 'Escape') {
				this.selectedNodeId = null;
				this.multiSelectedIds.clear();
				this.dragLink = null;
				this.lassoRect = null;
				this.clearPath();
				this.hud.updateInspector(null);
				this.hud.setDrawerOpen(false);
				this.hud.setHotkeysOpen(false);
			}
		});
	}

	private toCanvasCoords(evt: MouseEvent): { sx: number; sy: number } {
		const rect = this.canvasEl.getBoundingClientRect();
		return {
			sx: evt.clientX - rect.left,
			sy: evt.clientY - rect.top,
		};
	}

	private clearHoverPreview(): void {
		if (this.hoverPreviewTimer !== null) {
			window.clearTimeout(this.hoverPreviewTimer);
			this.hoverPreviewTimer = null;
		}
		this.activePreviewHeadings = null;
	}

	private scheduleHoverPreview(node: GraphNode): void {
		this.clearHoverPreview();
		if (node.kind !== 'note') return;
		const targetId = node.id;
		this.hoverPreviewTimer = window.setTimeout(() => {
			this.hoverPreviewTimer = null;
			if (this.hoveredNodeId !== targetId) return;
			const headings = this.loadNodePreviewHeadings(node);
			this.activePreviewHeadings = headings;
			this.hud.updateTooltip(
				node,
				this.hoverScreenX,
				this.hoverScreenY,
				this.width,
				this.height,
				headings,
				false,
			);
		}, 1500);
	}

	private loadNodePreviewHeadings(node: GraphNode): PreviewHeadingItem[] {
		if (!node.file) return [];
		const cache = this.app.metadataCache.getFileCache(node.file);
		if (!cache?.headings || cache.headings.length === 0) return [];
		return cache.headings.map((h) => ({
			level: h.level,
			text: h.heading,
		}));
	}

	private updateHoverTooltipForNode(node: GraphNode, sx: number, sy: number): void {
		const waiting = this.host.settings.enableHoverPreview && this.hoverPreviewTimer !== null;
		this.hud.updateTooltip(
			node,
			sx,
			sy,
			this.width,
			this.height,
			this.activePreviewHeadings,
			waiting,
		);
	}

	private async handleNodeClick(node: GraphNode, evt: PointerEvent): Promise<void> {
		this.renderer.triggerRipple(node.id, node.color);

		if (evt.shiftKey) {
			this.handlePathNodePick(node);
			return;
		}

		if (evt.altKey && node.kind === 'note') {
			this.setScope('local', node.path);
			return;
		}

		// Ctrl+Click / Cmd+Click opens the note in a new tab (or toggles tag filter for tag nodes)
		if (Keymap.isModEvent(evt)) {
			if (node.kind === 'tag') {
				const nextTag = this.filter.activeTagFilter === node.label ? null : node.label;
				this.filter.activeTagFilter = nextTag;
				this.rebuildGraph(true);
				return;
			}
			const targetText = node.kind === 'note' ? node.path : node.label;
			await this.app.workspace.openLinkText(targetText, '', true);
			return;
		}

		// Plain click selects/deselects the node in the graph view without leaving the graph
		if (this.selectedNodeId === node.id) {
			this.selectedNodeId = null;
		} else {
			this.selectedNodeId = node.id;
		}
	}

	private handlePathNodePick(node: GraphNode): void {
		if (!this.pathStartNodeId || (this.pathStartNodeId && this.pathEndNodeId)) {
			this.pathStartNodeId = node.id;
			this.pathEndNodeId = null;
			this.pathNodeIds = null;
			this.pathEdgeIds = null;
			this.hud.updatePathBanner(`Path start: ${node.label} — Shift+Click target node`);
			return;
		}

		if (this.pathStartNodeId === node.id) {
			this.clearPath();
			return;
		}

		this.pathEndNodeId = node.id;
		const res = findShortestPath(this.graphData, this.pathStartNodeId, this.pathEndNodeId);
		const startNode = this.graphData.nodeMap.get(this.pathStartNodeId);
		if (!res) {
			this.pathNodeIds = null;
			this.pathEdgeIds = null;
			this.hud.updatePathBanner(
				`No link path between ${startNode?.label ?? 'start'} and ${node.label}`,
			);
			return;
		}

		this.pathNodeIds = res.nodeIds;
		this.pathEdgeIds = res.edgeIds;
		this.hud.updatePathBanner(
			`${startNode?.label ?? 'Start'} → ${node.label} (${res.hopCount} hop${res.hopCount === 1 ? '' : 's'})`,
		);
	}

	clearPath(): void {
		this.pathStartNodeId = null;
		this.pathEndNodeId = null;
		this.pathNodeIds = null;
		this.pathEdgeIds = null;
		this.hud.updatePathBanner(null);
	}

	flyToNode(node: GraphNode): void {
		this.userAdjustedCamera = true;
		this.selectedNodeId = node.id;
		this.camera.targetPanX = node.x;
		this.camera.targetPanY = node.y;
		this.camera.targetZoom = Math.max(1.15, this.camera.targetZoom);
		this.camera.goalTargetX = node.x;
		this.camera.goalTargetY = node.y;
		this.camera.goalTargetZ = node.z;
		this.camera.targetDistance = Math.min(380, this.camera.distance);
		this.renderer.triggerRipple(node.id, this.theme.accent, 900);
	}

	inspectNode(node: GraphNode): void {
		this.selectedNodeId = node.id;
		const headings: PreviewHeadingItem[] = this.loadNodePreviewHeadings(node);

		const neighborSet = new Set<string>();
		const neighbors: GraphNode[] = [];
		for (const edge of this.graphData.edges) {
			if (edge.kind === 'suggested') continue;
			const otherId =
				edge.sourceId === node.id
					? edge.targetId
					: edge.targetId === node.id
						? edge.sourceId
						: null;
			if (otherId && !neighborSet.has(otherId)) {
				neighborSet.add(otherId);
				const other = this.graphData.nodeMap.get(otherId);
				if (other) neighbors.push(other);
			}
		}
		neighbors.sort((a, b) => b.degree - a.degree);

		this.hud.updateInspector({ node, headings, neighbors });
		this.renderer.triggerRipple(node.id, node.color, 750);
	}

	private async openNodeInCompanionSplit(node: GraphNode): Promise<void> {
		if (node.kind === 'tag') return;
		const targetText = node.kind === 'note' ? node.path : node.label;
		await this.app.workspace.openLinkText(targetText, '', 'split');
	}

	private async completeDragLink(srcNode: GraphNode, dstNode: GraphNode): Promise<void> {
		if (!srcNode.file) return;
		if (dstNode.kind === 'tag') {
			await addTagToNoteInVault(this.app, srcNode.file, dstNode.label);
			this.renderer.triggerRipple(dstNode.id, dstNode.color, 900);
			new Notice(`Tagged ${srcNode.label} with ${dstNode.label}`);
			return;
		}
		await linkNotesInVault(this.app, srcNode.file, dstNode.label);
		this.renderer.triggerRipple(srcNode.id, this.theme.nodeActive, 800);
		this.renderer.triggerRipple(dstNode.id, this.theme.nodeActive, 950);
		new Notice(`Linked ${srcNode.label} → ${dstNode.label}`);
	}

	private findTagNodeNearScreen(
		sx: number,
		sy: number,
		excludeId: string,
	): GraphNode | null {
		for (const n of this.graphData.nodes) {
			if (n.kind !== 'tag' || n.id === excludeId) continue;
			const proj = this.renderer.getProjectedNode(n.id);
			if (!proj || !proj.visible) continue;
			const r = Math.max(16, proj.sr + 10);
			if (Math.hypot(sx - proj.sx, sy - proj.sy) <= r) {
				return n;
			}
		}
		return null;
	}

	private async createQuickNote(tag: string | null): Promise<void> {
		const activeFolder = this.app.workspace.getActiveFile()?.parent?.path ?? '';
		const folder = activeFolder === '/' ? '' : activeFolder;
		const created = await createNoteInVault(this.app, 'New graph note', folder, tag);
		await this.app.workspace.openLinkText(created.path, '', 'split');
		new Notice(`Created ${created.basename}`);
	}

	private sweepOrphans(): void {
		const orphans = this.graphData.nodes.filter(
			(n) => n.kind === 'note' && n.degree === 0,
		);
		if (orphans.length === 0) {
			new Notice('No orphan notes in current view');
			return;
		}
		const target = orphans[this.orphanSweepIndex % orphans.length];
		this.orphanSweepIndex = (this.orphanSweepIndex + 1) % orphans.length;
		if (target) {
			this.flyToNode(target);
			this.inspectNode(target);
			new Notice(
				`Orphan ${((this.orphanSweepIndex - 1 + orphans.length) % orphans.length) + 1}/${orphans.length}: ${target.label}`,
			);
		}
	}

	private saveCurrentPreset(): void {
		const presets = this.host.settings.viewPresets ?? [];
		const idx = presets.length + 1;
		const preset: GraphViewPreset = {
			id: `preset-${Date.now()}`,
			name: `View ${idx}`,
			dimension: this.dimension,
			layoutMode: this.host.settings.layoutMode,
			theme: this.host.settings.theme,
			colorMode: this.host.settings.colorMode,
			scope: this.filter.scope,
			searchQuery: this.filter.searchQuery,
			activeTagFilter: this.filter.activeTagFilter,
		};
		void this.host.updateSettings({ viewPresets: [...presets, preset] }).then(() => {
			new Notice(`Saved ${preset.name}`);
		});
	}

	private applyPreset(preset: GraphViewPreset): void {
		this.setDimension(preset.dimension);
		this.filter.scope = preset.scope;
		this.filter.searchQuery = preset.searchQuery;
		this.filter.activeTagFilter = preset.activeTagFilter;
		void this.host
			.updateSettings({
				layoutMode: preset.layoutMode,
				theme: preset.theme,
				colorMode: preset.colorMode,
			})
			.then(() => {
				this.resetAndFitCamera();
				new Notice(`Applied ${preset.name}`);
			});
	}

	private deletePreset(id: string): void {
		const next = this.host.settings.viewPresets.filter((p) => p.id !== id);
		void this.host.updateSettings({ viewPresets: next });
	}

	private flyToQuery(query: string): void {
		const q = query.toLowerCase();
		const exact = this.graphData.nodes.find((n) => n.label.toLowerCase() === q);
		const match = exact ?? this.graphData.nodes[0];
		if (match) {
			this.flyToNode(match);
			new Notice(`Focused on ${match.label}`);
		}
	}

	private showNodeContextMenu(node: GraphNode, evt: MouseEvent): void {
		const menu = new Menu();

		if (node.kind === 'note' || node.kind === 'unresolved') {
			menu.addItem((item) =>
				item
					.setTitle(node.kind === 'note' ? 'Open note' : 'Create note')
					.setIcon('file-text')
					.onClick(() => {
						void this.app.workspace.openLinkText(
							node.kind === 'note' ? node.path : node.label,
							'',
							false,
						);
					}),
			);

			menu.addItem((item) =>
				item
					.setTitle('Open in new tab')
					.setIcon('file-plus')
					.onClick(() => {
						void this.app.workspace.openLinkText(
							node.kind === 'note' ? node.path : node.label,
							'',
							true,
						);
					}),
			);
		}

		menu.addItem((item) =>
			item
				.setTitle('Open in companion split')
				.setIcon('columns')
				.onClick(() => {
					void this.openNodeInCompanionSplit(node);
				}),
		);

		menu.addItem((item) =>
			item
				.setTitle('Inspect note details')
				.setIcon('info')
				.onClick(() => {
					this.inspectNode(node);
				}),
		);

		menu.addItem((item) =>
			item
				.setTitle('Fly camera here')
				.setIcon('crosshair')
				.onClick(() => {
					this.flyToNode(node);
				}),
		);

		if (node.kind === 'note') {
			menu.addItem((item) =>
				item
					.setTitle('Focus local graph here')
					.setIcon('focus')
					.onClick(() => {
						this.setScope('local', node.path);
					}),
			);
		}

		menu.addSeparator();

		const startNode = this.pathStartNodeId
			? this.graphData.nodeMap.get(this.pathStartNodeId)
			: null;
		if (startNode && startNode.id !== node.id && !this.pathEndNodeId) {
			menu.addItem((item) =>
				item
					.setTitle(`Trace path from ${startNode.label}`)
					.setIcon('git-branch')
					.onClick(() => {
						this.handlePathNodePick(node);
					}),
			);
		} else {
			menu.addItem((item) =>
				item
					.setTitle('Trace path from here')
					.setIcon('git-branch')
					.onClick(() => {
						this.pathStartNodeId = null;
						this.pathEndNodeId = null;
						this.handlePathNodePick(node);
					}),
			);
		}

		menu.addItem((item) =>
			item
				.setTitle(node.pinned ? 'Unpin position' : 'Pin position')
				.setIcon('pin')
				.onClick(() => {
					node.pinned = !node.pinned;
					this.renderer.triggerRipple(node.id, node.color);
				}),
		);

		if (node.primaryTag) {
			const tag = node.primaryTag;
			menu.addItem((item) =>
				item
					.setTitle(
						this.filter.activeTagFilter === tag
							? `Clear ${tag} filter`
							: `Isolate ${tag} cluster`,
					)
					.setIcon('tag')
					.onClick(() => {
						this.filter.activeTagFilter =
							this.filter.activeTagFilter === tag ? null : tag;
						this.rebuildGraph(true);
					}),
			);
		}

		if (node.kind === 'note') {
			menu.addItem((item) =>
				item
					.setTitle('Copy wikilink')
					.setIcon('link')
					.onClick(async () => {
						await navigator.clipboard.writeText(`[[${node.label}]]`);
						new Notice(`Copied [[${node.label}]]`);
					}),
			);
		}

		menu.showAtMouseEvent(evt);
	}

	private showBackgroundContextMenu(evt: MouseEvent): void {
		const menu = new Menu();
		menu.addItem((item) =>
			item
				.setTitle('Fit and reset view')
				.setIcon('scan')
				.onClick(() => this.resetAndFitCamera()),
		);
		menu.addItem((item) =>
			item
				.setTitle(this.dimension === '2d' ? 'Switch to 3d orbital' : 'Switch to 2d planar')
				.setIcon('orbit')
				.onClick(() => this.toggleDimension()),
		);
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle('New note here')
				.setIcon('plus')
				.onClick(() => {
					void this.createQuickNote(this.filter.activeTagFilter);
				}),
		);
		menu.addItem((item) =>
			item
				.setTitle('Sweep orphan notes')
				.setIcon('compass')
				.onClick(() => this.sweepOrphans()),
		);
		menu.addItem((item) =>
			item
				.setTitle('Replay vault growth')
				.setIcon('history')
				.onClick(() => this.startReplay()),
		);
		menu.addItem((item) =>
			item
				.setTitle('Export snapshot image')
				.setIcon('camera')
				.onClick(() => this.exportPng()),
		);
		menu.addItem((item) =>
			item
				.setTitle('Unpin all nodes')
				.setIcon('pin-off')
				.onClick(() => this.unpinAllNodes()),
		);
		menu.showAtMouseEvent(evt);
	}

	private unpinAllNodes(): void {
		for (const node of this.graphData.nodes) {
			node.pinned = false;
		}
		new Notice('Unpinned all nodes');
	}

	private exportPng(): void {
		try {
			const dataUrl = this.canvasEl.toDataURL('image/png');
			const link = createEl('a');
			link.href = dataUrl;
			link.download = `lumen-graph-${Date.now()}.png`;
			link.click();
			new Notice('Exported graph snapshot');
		} catch {
			new Notice('Unable to export graph snapshot');
		}
	}

	private startReplay(): void {
		const files = this.app.vault
			.getMarkdownFiles()
			.map((f) => f.stat.ctime)
			.sort((a, b) => a - b);
		if (files.length === 0) {
			new Notice('No notes available for growth replay');
			return;
		}
		this.replayTimestamps = files;
		this.replayIndex = 0;
		this.replayTimerMs = 0;
		this.replayActive = true;
		this.replayPlaying = true;
		this.filter.timelineCutoff = files[0] ?? null;
		this.rebuildGraph(true);
		this.syncReplayHud();
	}

	private seekReplay(progress: number): void {
		if (!this.replayActive || this.replayTimestamps.length === 0) return;
		const idx = Math.min(
			this.replayTimestamps.length - 1,
			Math.max(0, Math.round(progress * (this.replayTimestamps.length - 1))),
		);
		this.replayIndex = idx;
		this.filter.timelineCutoff = this.replayTimestamps[idx] ?? null;
		this.rebuildGraph(true);
		this.syncReplayHud();
	}

	private stopReplay(): void {
		this.replayActive = false;
		this.replayPlaying = false;
		this.filter.timelineCutoff = null;
		this.hud.updateReplayBar(false, false, 1, '');
		this.rebuildGraph(true);
	}

	private syncReplayHud(): void {
		if (!this.replayActive) return;
		const total = this.replayTimestamps.length;
		const ts = this.replayTimestamps[this.replayIndex] ?? Date.now();
		const dateStr = new Date(ts).toISOString().slice(0, 10);
		const progress = total > 1 ? this.replayIndex / (total - 1) : 1;
		this.hud.updateReplayBar(
			true,
			this.replayPlaying,
			progress,
			`${dateStr} (${this.replayIndex + 1}/${total})`,
		);
	}

	private rebuildGraph(preservePositions: boolean): void {
		this.theme = resolveTheme(this.host.settings);
		const prevMap = preservePositions ? this.graphData.nodeMap : undefined;
		const prevIds = preservePositions ? new Set(this.graphData.nodeMap.keys()) : null;

		this.graphData = buildGraphData(
			this.app,
			this.host.settings,
			this.filter,
			this.theme,
			this.dimension === '3d',
			prevMap,
			this.host.settings.showUnlinkedMentions ? this.suggestedMentions : [],
		);

		if (this.host.settings.showUnlinkedMentions) {
			void detectUnlinkedMentions(
				this.app,
				this.graphData.nodes,
				this.graphData.edges,
			).then((found) => {
				if (!this.host.settings.showUnlinkedMentions) return;
				const changed =
					found.length !== this.suggestedMentions.length ||
					found.some(
						(m, i) =>
							m.sourceId !== this.suggestedMentions[i]?.sourceId ||
							m.targetId !== this.suggestedMentions[i]?.targetId,
					);
				if (changed) {
					this.suggestedMentions = found;
					this.graphData = buildGraphData(
						this.app,
						this.host.settings,
						this.filter,
						this.theme,
						this.dimension === '3d',
						this.graphData.nodeMap,
						this.suggestedMentions,
					);
					this.hud.updateTelemetry(this.graphData, this.dimension, this.filter);
				}
			});
		}

		if (this.replayActive && prevIds) {
			for (const node of this.graphData.nodes) {
				if (!prevIds.has(node.id)) {
					this.renderer.triggerRipple(node.id, node.color, 650);
				}
			}
		}

		this.hud.updateClusters(this.graphData.clusters, this.filter.activeTagFilter);
		this.hud.updateTelemetry(this.graphData, this.dimension, this.filter);
	}

	resetAndFitCamera(): void {
		this.userAdjustedCamera = false;
		const nodes = this.graphData.nodes;
		if (nodes.length === 0) {
			this.camera.panX = 0;
			this.camera.panY = 0;
			this.camera.zoom = 1;
			this.camera.targetPanX = 0;
			this.camera.targetPanY = 0;
			this.camera.targetZoom = 1;
			this.camera.targetX = 0;
			this.camera.targetY = 0;
			this.camera.targetZ = 0;
			this.camera.goalTargetX = 0;
			this.camera.goalTargetY = 0;
			this.camera.goalTargetZ = 0;
			this.camera.distance = 600;
			this.camera.targetDistance = 600;
			return;
		}

		let minX = Infinity;
		let maxX = -Infinity;
		let minY = Infinity;
		let maxY = -Infinity;
		let cx = 0;
		let cy = 0;
		let cz = 0;

		for (const n of nodes) {
			if (n.x < minX) minX = n.x;
			if (n.x > maxX) maxX = n.x;
			if (n.y < minY) minY = n.y;
			if (n.y > maxY) maxY = n.y;
			cx += n.x;
			cy += n.y;
			cz += n.z;
		}

		cx /= nodes.length;
		cy /= nodes.length;
		cz /= nodes.length;

		// Account for HUD top pill bar, bottom telemetry, and label padding, especially on small panes
		const isCompact = this.width < 460 || this.height < 360;
		const availW = Math.max(80, this.width - (isCompact ? 36 : 72));
		const availH = Math.max(80, this.height - (isCompact ? 86 : 112));

		const spanX = Math.max(110, maxX - minX + 110);
		const spanY = Math.max(110, maxY - minY + 110);
		const fitZoom = Math.max(
			0.1,
			Math.min(1.55, Math.min(availW / spanX, availH / spanY) * 0.88),
		);

		this.camera.targetPanX = cx;
		this.camera.targetPanY = cy;
		this.camera.targetZoom = fitZoom;

		this.camera.goalTargetX = cx;
		this.camera.goalTargetY = cy;
		this.camera.goalTargetZ = cz;

		const fov = this.host.settings.fov3d;
		const distX = (spanX * fov) / availW;
		const distY = (spanY * fov) / availH;
		this.camera.targetDistance = Math.max(200, Math.min(2400, Math.max(distX, distY) * 1.12));
		this.camera.vyaw = 0;
		this.camera.vpitch = 0;
		this.camera.vdistance = 0;
	}

	private renderCurrentFrame(now: number): void {
		if (!this.ctx || this.width <= 0 || this.height <= 0) return;
		const boostedIds = new Set<string>();
		for (const [id, until] of this.recentSaveMap.entries()) {
			if (now < until) {
				boostedIds.add(id);
			} else {
				this.recentSaveMap.delete(id);
			}
		}
		try {
			this.renderer.render(
				this.ctx,
				this.graphData,
				this.camera,
				this.host.settings,
				this.theme,
				{
					width: this.width,
					height: this.height,
					dpr: this.dpr,
					timeMs: now,
					is3d: this.dimension === '3d',
					hoveredNodeId: this.hoveredNodeId,
					hoveredClusterTag: this.hoveredClusterTag,
					selectedNodeId: this.selectedNodeId,
					multiSelectedIds: this.multiSelectedIds.size > 0 ? this.multiSelectedIds : null,
					pathStartNodeId: this.pathStartNodeId,
					pathNodeIds: this.pathNodeIds,
					pathEdgeIds: this.pathEdgeIds,
					boostedNodeIds: boostedIds.size > 0 ? boostedIds : null,
					dragLink: this.dragLink,
					lassoRect: this.lassoRect,
				},
			);
		} catch {
			// Prevent a transient frame error from permanently halting the render loop.
		}
	}

	private startLoop(): void {
		let lastNow = performance.now();

		const tick = (now: number) => {
			this.rafId = window.requestAnimationFrame(tick);
			const dt = Math.min(100, Math.max(0, now - lastNow));
			lastNow = now;

			// Advance Vault Growth Replay
			if (this.replayActive && this.replayPlaying) {
				this.replayTimerMs += dt;
				const stepInterval = Math.max(
					90,
					Math.min(480, 3200 / Math.max(1, this.replayTimestamps.length)),
				);
				if (this.replayTimerMs >= stepInterval) {
					this.replayTimerMs = 0;
					if (this.replayIndex < this.replayTimestamps.length - 1) {
						this.replayIndex += 1;
						this.filter.timelineCutoff = this.replayTimestamps[this.replayIndex] ?? null;
						this.rebuildGraph(true);
						this.syncReplayHud();
					} else {
						this.replayPlaying = false;
						this.syncReplayHud();
					}
				}
			}

			if (!this.physicsPaused) {
				stepPhysics(
					this.graphData,
					this.host.settings,
					this.dimension === '3d',
					this.draggedNodeId,
				);
			}

			// Smooth camera easing & 3D orbit inertia
			if (this.dimension === '2d') {
				this.camera.panX += (this.camera.targetPanX - this.camera.panX) * 0.14;
				this.camera.panY += (this.camera.targetPanY - this.camera.panY) * 0.14;
				this.camera.zoom += (this.camera.targetZoom - this.camera.zoom) * 0.14;
			} else {
				this.camera.targetX += (this.camera.goalTargetX - this.camera.targetX) * 0.12;
				this.camera.targetY += (this.camera.goalTargetY - this.camera.targetY) * 0.12;
				this.camera.targetZ += (this.camera.goalTargetZ - this.camera.targetZ) * 0.12;

				if (this.pointerMode !== 'orbit') {
					this.camera.yaw += this.camera.vyaw;
					this.camera.pitch = Math.max(
						-1.42,
						Math.min(1.42, this.camera.pitch + this.camera.vpitch),
					);
					this.camera.vyaw *= 0.9;
					this.camera.vpitch *= 0.9;

					if (
						this.host.settings.autoOrbit3d &&
						!this.hoveredNodeId &&
						this.pointerMode === 'none'
					) {
						this.camera.yaw += this.host.settings.autoOrbitSpeed * 0.008;
					}
				}

				if (Math.abs(this.camera.vdistance) > 0.1) {
					this.camera.distance = Math.max(
						140,
						Math.min(2600, this.camera.distance + this.camera.vdistance),
					);
					this.camera.targetDistance = this.camera.distance;
					this.camera.vdistance *= 0.84;
				} else {
					this.camera.distance += (this.camera.targetDistance - this.camera.distance) * 0.12;
				}
			}

			this.renderCurrentFrame(now);
		};

		this.rafId = window.requestAnimationFrame(tick);
	}
}
