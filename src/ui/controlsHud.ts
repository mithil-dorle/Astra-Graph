/**
 * Floating frosted-glass HUD overlay for the graph view:
 * - Top-right compact pill bar and collapsible controls drawer
 * - Bottom telemetry ribbon and toggleable hotkeys card
 * - Left-docked Mini-Inspector, path banner, hover preview card, and timeline replay bar
 */
import { setIcon, setTooltip } from 'obsidian';
import {
	AstraGraphSettings,
	ClusterInfo,
	GraphColorMode,
	GraphData,
	GraphDimension,
	GraphLayoutMode,
	GraphNode,
	GraphViewFilterState,
	GraphViewPreset,
	ThemeId,
	ThemePalette,
} from '../types';
import { THEME_LIST } from '../graph/themes';

export interface PreviewHeadingItem {
	level: number;
	text: string;
}

export interface InspectorDetails {
	node: GraphNode;
	headings: PreviewHeadingItem[];
	neighbors: GraphNode[];
}

export interface HudCallbacks {
	onDimensionChange: (dim: GraphDimension) => void;
	onFilterChange: (patch: Partial<GraphViewFilterState>) => void;
	onSettingsPatch: (patch: Partial<AstraGraphSettings>) => void;
	onTogglePause: () => void;
	onResetCamera: () => void;
	onClusterHover: (tag: string | null) => void;
	onOpenPluginSettings: () => void;
	onFlyToQuery: (query: string) => void;
	onClearPath: () => void;
	onStartReplay: () => void;
	onReplayTogglePlay: () => void;
	onReplaySeek: (progress: number) => void;
	onReplayStop: () => void;
	onExportPng: () => void;
	onUnpinAll: () => void;
	onSweepOrphans: () => void;
	onCreateNoteQuick: () => void;
	onSavePreset: () => void;
	onApplyPreset: (preset: GraphViewPreset) => void;
	onDeletePreset: (id: string) => void;
	onInspectorOpenNote: (node: GraphNode) => void;
	onInspectorSplitOpen: (node: GraphNode) => void;
	onInspectorOpenHeading: (node: GraphNode, headingText: string) => void;
	onInspectorLocalGraph: (node: GraphNode) => void;
	onInspectorTracePath: (node: GraphNode) => void;
	onInspectorSelectNeighbor: (node: GraphNode) => void;
	onInspectorClose: () => void;
}

/** Manages all interactive glass HUD overlays floating above the graph canvas. */
export class GraphControlsHud {
	private rootEl: HTMLElement;
	private pillBarEl: HTMLElement;
	private drawerEl: HTMLElement;
	private tooltipEl: HTMLElement;
	private bottomBarEl: HTMLElement;
	private telemetryEl: HTMLElement;
	private hotkeysToggleBtn!: HTMLButtonElement;
	private hotkeysCardEl: HTMLElement;
	private pathBannerEl: HTMLElement;
	private inspectorEl: HTMLElement;
	private replayBarEl: HTMLElement;
	private replayPlayBtn!: HTMLButtonElement;
	private replayDateEl!: HTMLElement;
	private replayRangeEl!: HTMLInputElement;
	private searchInputEl: HTMLInputElement;
	private clusterListEl: HTMLElement;
	private presetListEl!: HTMLElement;

	private dim2dBtn: HTMLButtonElement;
	private dim3dBtn: HTMLButtonElement;
	private scopeBtn: HTMLButtonElement;
	private pauseBtn: HTMLButtonElement;
	private drawerToggleBtn: HTMLButtonElement;
	private localDepthRowEl: HTMLElement;
	private depthBtns: Map<number, HTMLButtonElement> = new Map();
	private layoutBtns: Map<GraphLayoutMode, HTMLButtonElement> = new Map();
	private colorModeBtns: Map<GraphColorMode, HTMLButtonElement> = new Map();
	private themeBtns: Map<ThemeId, HTMLButtonElement> = new Map();
	private syncCallbacks: Array<
		(filter: GraphViewFilterState, settings: AstraGraphSettings) => void
	> = [];

	private drawerOpen = false;
	private hotkeysOpen = false;
	private paused = false;

	constructor(
		containerEl: HTMLElement,
		private callbacks: HudCallbacks,
		initialFilter: GraphViewFilterState,
		initialSettings: AstraGraphSettings,
		initialDim: GraphDimension,
	) {
		this.rootEl = containerEl.createDiv({ cls: 'ag-hud-layer' });

		// 1. Minimal Floating Top-Right Pill Bar
		this.pillBarEl = this.rootEl.createDiv({ cls: 'ag-pill-bar' });

		const dimGroup = this.pillBarEl.createDiv({ cls: 'ag-segmented' });
		this.dim2dBtn = dimGroup.createEl('button', {
			cls: 'ag-seg-btn',
			text: '2D',
			attr: { type: 'button' },
		});
		this.dim3dBtn = dimGroup.createEl('button', {
			cls: 'ag-seg-btn',
			text: '3D',
			attr: { type: 'button' },
		});
		this.dim2dBtn.addEventListener('click', () => this.callbacks.onDimensionChange('2d'));
		this.dim3dBtn.addEventListener('click', () => this.callbacks.onDimensionChange('3d'));

		this.scopeBtn = this.pillBarEl.createEl('button', {
			cls: 'ag-icon-btn ag-scope-pill',
			attr: { type: 'button' },
		});
		this.scopeBtn.addEventListener('click', () => {
			const nextScope = this.scopeBtn.dataset.scope === 'local' ? 'global' : 'local';
			this.callbacks.onFilterChange({ scope: nextScope });
		});

		this.pauseBtn = this.createIconButton(this.pillBarEl, 'pause', 'Pause physics (Space)', () => {
			this.callbacks.onTogglePause();
		});

		this.createIconButton(this.pillBarEl, 'scan', 'Fit and reset view (R)', () => {
			this.callbacks.onResetCamera();
		});

		this.drawerToggleBtn = this.createIconButton(
			this.pillBarEl,
			'sliders-horizontal',
			'Graph controls',
			() => {
				this.setDrawerOpen(!this.drawerOpen);
			},
		);

		this.createIconButton(this.pillBarEl, 'settings', 'Open plugin settings', () => {
			this.callbacks.onOpenPluginSettings();
		});

		// 2. Collapsible Floating Glass Drawer
		this.drawerEl = this.rootEl.createDiv({ cls: 'ag-drawer is-collapsed' });

		const searchWrap = this.drawerEl.createDiv({ cls: 'ag-search-wrap' });
		const searchIconEl = searchWrap.createSpan({ cls: 'ag-search-icon' });
		setIcon(searchIconEl, 'search');
		this.searchInputEl = searchWrap.createEl('input', {
			cls: 'ag-search-input',
			attr: {
				type: 'text',
				placeholder: 'Filter or press enter to fly...',
			},
		});
		this.searchInputEl.value = initialFilter.searchQuery;
		this.searchInputEl.addEventListener('input', () => {
			this.callbacks.onFilterChange({ searchQuery: this.searchInputEl.value });
		});
		this.searchInputEl.addEventListener('keydown', (evt: KeyboardEvent) => {
			if (evt.key === 'Enter' && this.searchInputEl.value.trim().length > 0) {
				evt.preventDefault();
				this.callbacks.onFlyToQuery(this.searchInputEl.value.trim());
			}
		});
		const clearSearchBtn = searchWrap.createEl('button', {
			cls: 'ag-search-clear',
			attr: { type: 'button', 'aria-label': 'Clear filter' },
		});
		setIcon(clearSearchBtn, 'x');
		clearSearchBtn.addEventListener('click', () => {
			this.searchInputEl.value = '';
			this.callbacks.onFilterChange({ searchQuery: '', activeTagFilter: null });
		});

		// Local graph depth selector
		this.localDepthRowEl = this.drawerEl.createDiv({ cls: 'ag-section ag-local-depth-row' });
		this.localDepthRowEl.createDiv({ cls: 'ag-section-label', text: 'Local depth' });
		const depthPills = this.localDepthRowEl.createDiv({ cls: 'ag-depth-pills' });
		for (const d of [1, 2, 3]) {
			const btn = depthPills.createEl('button', {
				cls: 'ag-chip-btn',
				text: `${d} hop${d > 1 ? 's' : ''}`,
				attr: { type: 'button' },
			});
			btn.addEventListener('click', () => {
				this.callbacks.onFilterChange({ localDepth: d });
			});
			this.depthBtns.set(d, btn);
		}

		// Layout mode selector
		const layoutSection = this.drawerEl.createDiv({ cls: 'ag-section' });
		layoutSection.createDiv({ cls: 'ag-section-label', text: 'Layout geometry' });
		const layoutGrid = layoutSection.createDiv({ cls: 'ag-depth-pills' });
		const layouts: Array<{ id: GraphLayoutMode; label: string }> = [
			{ id: 'force', label: 'Constellation' },
			{ id: 'orbital', label: 'Orbital' },
			{ id: 'galaxy', label: 'Tag galaxy' },
			{ id: 'helix', label: 'DNA helix' },
			{ id: 'solar', label: 'Solar system' },
			{ id: 'sphere', label: 'Neural sphere' },
		];
		for (const l of layouts) {
			const btn = layoutGrid.createEl('button', {
				cls: 'ag-chip-btn',
				text: l.label,
				attr: { type: 'button' },
			});
			btn.addEventListener('click', () => {
				this.callbacks.onSettingsPatch({ layoutMode: l.id });
			});
			this.layoutBtns.set(l.id, btn);
		}

		// Color & Heatmap mode selector
		const colorModeSection = this.drawerEl.createDiv({ cls: 'ag-section' });
		colorModeSection.createDiv({ cls: 'ag-section-label', text: 'Color mode' });
		const colorModeGrid = colorModeSection.createDiv({ cls: 'ag-depth-pills' });
		const colorModes: Array<{ id: GraphColorMode; label: string }> = [
			{ id: 'clusters', label: 'Tag clusters' },
			{ id: 'recency', label: 'Recency' },
			{ id: 'centrality', label: 'Centrality' },
			{ id: 'length', label: 'Note length' },
		];
		for (const m of colorModes) {
			const btn = colorModeGrid.createEl('button', {
				cls: 'ag-chip-btn',
				text: m.label,
				attr: { type: 'button' },
			});
			btn.addEventListener('click', () => {
				this.callbacks.onSettingsPatch({ colorMode: m.id });
			});
			this.colorModeBtns.set(m.id, btn);
		}

		// Theme switcher
		const themeSection = this.drawerEl.createDiv({ cls: 'ag-section' });
		themeSection.createDiv({ cls: 'ag-section-label', text: 'Color theme' });
		const themeGrid = themeSection.createDiv({ cls: 'ag-theme-grid' });
		for (const t of THEME_LIST) {
			const btn = themeGrid.createEl('button', {
				cls: 'ag-theme-chip',
				attr: { type: 'button' },
			});
			const dot = btn.createSpan({ cls: 'ag-theme-dot' });
			dot.style.backgroundColor = t.accent;
			dot.style.boxShadow = `0 0 8px ${t.accent}`;
			btn.createSpan({ text: t.name });
			btn.addEventListener('click', () => {
				this.callbacks.onSettingsPatch({ theme: t.id });
			});
			this.themeBtns.set(t.id, btn);
		}

		// Visual & Graph toggles
		const togglesSection = this.drawerEl.createDiv({ cls: 'ag-section' });
		togglesSection.createDiv({ cls: 'ag-section-label', text: 'Layers and effects' });
		const toggleGrid = togglesSection.createDiv({ cls: 'ag-toggle-grid' });

		this.createTogglePill(
			toggleGrid,
			'Tag clusters',
			(s) => s.showClusterNebulae,
			(v) => this.callbacks.onSettingsPatch({ showClusterNebulae: v, clusterByTags: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Energy pulses',
			(s) => s.animatePulses,
			(v) => this.callbacks.onSettingsPatch({ animatePulses: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Adaptive pulses',
			(s) => s.adaptivePulseSpeed,
			(v) => this.callbacks.onSettingsPatch({ adaptivePulseSpeed: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Suggested links',
			(s) => s.showUnlinkedMentions,
			(v) => this.callbacks.onSettingsPatch({ showUnlinkedMentions: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Arrows',
			(s) => s.showArrows,
			(v) => this.callbacks.onSettingsPatch({ showArrows: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Starfield',
			(s) => s.showStarfield,
			(v) => this.callbacks.onSettingsPatch({ showStarfield: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Hub rings',
			(s) => s.showHubRings,
			(v) => this.callbacks.onSettingsPatch({ showHubRings: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Node shapes',
			(s) => s.customNodeShapes,
			(v) => this.callbacks.onSettingsPatch({ customNodeShapes: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Clean labels',
			(s) => s.avoidLabelOverlap,
			(v) => this.callbacks.onSettingsPatch({ avoidLabelOverlap: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Orphans',
			(_s, f) => f.showOrphans,
			(v) => this.callbacks.onFilterChange({ showOrphans: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Ghost links',
			(_s, f) => f.showUnresolved,
			(v) => this.callbacks.onFilterChange({ showUnresolved: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Tag nodes',
			(_s, f) => f.showTagNodes,
			(v) => this.callbacks.onFilterChange({ showTagNodes: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Auto-orbit 3D',
			(s) => s.autoOrbit3d,
			(v) => this.callbacks.onSettingsPatch({ autoOrbit3d: v }),
		);
		this.createTogglePill(
			toggleGrid,
			'Follow note',
			(_s, f) => f.followActiveNote,
			(v) => this.callbacks.onFilterChange({ followActiveNote: v }),
		);

		// Quick sliders
		const slidersSection = this.drawerEl.createDiv({ cls: 'ag-section' });
		slidersSection.createDiv({ cls: 'ag-section-label', text: 'Tuning' });
		this.createSlider(
			slidersSection,
			'Glow intensity',
			0,
			2.2,
			0.05,
			(s) => s.glowIntensity,
			(v) => this.callbacks.onSettingsPatch({ glowIntensity: v }),
		);
		this.createSlider(
			slidersSection,
			'Pulse speed',
			0.2,
			2.5,
			0.1,
			(s) => s.pulseSpeed,
			(v) => this.callbacks.onSettingsPatch({ pulseSpeed: v }),
		);
		this.createSlider(
			slidersSection,
			'Repulsion',
			80,
			600,
			10,
			(s) => s.repulsionForce,
			(v) => this.callbacks.onSettingsPatch({ repulsionForce: v }),
		);
		this.createSlider(
			slidersSection,
			'Link length',
			50,
			220,
			5,
			(s) => s.linkDistance,
			(v) => this.callbacks.onSettingsPatch({ linkDistance: v }),
		);

		// Quick Actions
		const actionsSection = this.drawerEl.createDiv({ cls: 'ag-section' });
		actionsSection.createDiv({ cls: 'ag-section-label', text: 'Actions' });
		const actionsRow = actionsSection.createDiv({ cls: 'ag-toggle-grid' });
		this.createActionChip(actionsRow, 'plus', 'New note', () => {
			this.callbacks.onCreateNoteQuick();
		});
		this.createActionChip(actionsRow, 'compass', 'Sweep orphans', () => {
			this.callbacks.onSweepOrphans();
		});
		this.createActionChip(actionsRow, 'history', 'Replay growth', () => {
			this.callbacks.onStartReplay();
		});
		this.createActionChip(actionsRow, 'camera', 'Export PNG', () => {
			this.callbacks.onExportPng();
		});
		this.createActionChip(actionsRow, 'pin-off', 'Unpin all', () => {
			this.callbacks.onUnpinAll();
		});

		// Saved View Presets
		const presetsSection = this.drawerEl.createDiv({ cls: 'ag-section' });
		const presetHead = presetsSection.createDiv({ cls: 'ag-hk-header' });
		presetHead.createDiv({ cls: 'ag-section-label', text: 'View presets' });
		const savePresetBtn = presetHead.createEl('button', {
			cls: 'ag-chip-btn',
			text: 'Save view',
			attr: { type: 'button' },
		});
		savePresetBtn.addEventListener('click', () => this.callbacks.onSavePreset());
		this.presetListEl = presetsSection.createDiv({ cls: 'ag-cluster-list' });

		// Tag cluster legend
		const clusterSection = this.drawerEl.createDiv({ cls: 'ag-section' });
		clusterSection.createDiv({ cls: 'ag-section-label', text: 'Tag clusters' });
		this.clusterListEl = clusterSection.createDiv({ cls: 'ag-cluster-list' });

		// 3. Path Tracing Banner
		this.pathBannerEl = this.rootEl.createDiv({ cls: 'ag-path-banner is-hidden' });

		// 3b. Mini-Inspector Card
		this.inspectorEl = this.rootEl.createDiv({ cls: 'ag-inspector is-hidden' });

		// 4. Timeline Growth Replay Scrubber
		this.replayBarEl = this.rootEl.createDiv({ cls: 'ag-replay-bar is-hidden' });
		this.buildReplayBar();

		// 5. Hover Tooltip
		this.tooltipEl = this.rootEl.createDiv({ cls: 'ag-tooltip is-hidden' });

		// 6. Hotkeys Reference Popover Card
		this.hotkeysCardEl = this.rootEl.createDiv({ cls: 'ag-hotkeys-card is-collapsed' });
		this.buildHotkeysCard();

		// 7. Bottom Ribbon (Telemetry + Hotkeys Toggle)
		this.bottomBarEl = this.rootEl.createDiv({ cls: 'ag-bottom-bar' });
		this.telemetryEl = this.bottomBarEl.createDiv({ cls: 'ag-telemetry' });
		this.hotkeysToggleBtn = this.bottomBarEl.createEl('button', {
			cls: 'ag-hotkeys-btn',
			attr: { type: 'button', 'aria-label': 'Toggle hotkeys (?)' },
		});
		const hkIcon = this.hotkeysToggleBtn.createSpan({ cls: 'ag-scope-icon' });
		setIcon(hkIcon, 'keyboard');
		this.hotkeysToggleBtn.createSpan({ cls: 'ag-hotkeys-label', text: 'Hotkeys' });
		setTooltip(this.hotkeysToggleBtn, 'Toggle hotkeys guide (?)');
		this.hotkeysToggleBtn.addEventListener('click', () => {
			this.toggleHotkeys();
		});

		this.syncState(initialFilter, initialSettings, initialDim, false);
	}

	private buildHotkeysCard(): void {
		const head = this.hotkeysCardEl.createDiv({ cls: 'ag-hk-header' });
		head.createSpan({ cls: 'ag-section-label', text: 'Controls and hotkeys' });
		const closeBtn = head.createEl('button', {
			cls: 'ag-search-clear',
			attr: { type: 'button', 'aria-label': 'Close hotkeys' },
		});
		setIcon(closeBtn, 'x');
		closeBtn.addEventListener('click', () => this.setHotkeysOpen(false));

		const grid = this.hotkeysCardEl.createDiv({ cls: 'ag-hk-grid' });
		const entries: Array<[string, string]> = [
			['Click node', 'Select and highlight'],
			['Ctrl+Click', 'Open note in new tab'],
			['Hover 1.5s', 'Preview headings'],
			['Ctrl+Shift+Drag', 'Link two notes'],
			['Shift+Drag box', 'Multi-select lasso'],
			['Shift+Click', 'Trace shortest path'],
			['Alt+Click', 'Open local graph'],
			['Double-click', 'Pin node / fit canvas'],
			['Right-click', 'Node or canvas actions'],
			['O', 'Open companion split'],
			['I', 'Inspect selected node'],
			['N', 'Create new note'],
			['S', 'Sweep orphan notes'],
			['Space', 'Pause / resume physics'],
			['3', 'Toggle 2d / 3d view'],
			['R / F', 'Fit and reset view'],
			['/', 'Search and fly to note'],
			['?', 'Toggle hotkeys card'],
			['Esc', 'Clear selection / close'],
		];

		for (const [key, desc] of entries) {
			const row = grid.createDiv({ cls: 'ag-hk-row' });
			row.createSpan({ cls: 'ag-hk-key', text: key });
			row.createSpan({ cls: 'ag-hk-desc', text: desc });
		}
	}

	private buildReplayBar(): void {
		this.replayPlayBtn = this.createIconButton(
			this.replayBarEl,
			'pause',
			'Play or pause replay',
			() => this.callbacks.onReplayTogglePlay(),
		);
		this.replayRangeEl = this.replayBarEl.createEl('input', {
			cls: 'ag-replay-range',
			attr: { type: 'range', min: '0', max: '1', step: '0.005' },
		});
		this.replayRangeEl.addEventListener('input', () => {
			this.callbacks.onReplaySeek(parseFloat(this.replayRangeEl.value));
		});
		this.replayDateEl = this.replayBarEl.createSpan({ cls: 'ag-replay-date', text: '0 / 0' });
		this.createIconButton(this.replayBarEl, 'x', 'Exit timeline replay', () => {
			this.callbacks.onReplayStop();
		});
	}

	private createActionChip(
		parent: HTMLElement,
		icon: string,
		label: string,
		onClick: () => void,
	): void {
		const btn = parent.createEl('button', {
			cls: 'ag-chip-btn',
			attr: { type: 'button' },
		});
		const iconEl = btn.createSpan({ cls: 'ag-scope-icon' });
		setIcon(iconEl, icon);
		btn.createSpan({ text: label });
		btn.addEventListener('click', onClick);
	}

	private createIconButton(
		parent: HTMLElement,
		icon: string,
		tooltip: string,
		onClick: () => void,
	): HTMLButtonElement {
		const btn = parent.createEl('button', {
			cls: 'ag-icon-btn',
			attr: { type: 'button', 'aria-label': tooltip },
		});
		setIcon(btn, icon);
		setTooltip(btn, tooltip);
		btn.addEventListener('click', onClick);
		return btn;
	}

	private createTogglePill(
		parent: HTMLElement,
		label: string,
		getter: (s: AstraGraphSettings, f: GraphViewFilterState) => boolean,
		onChange: (val: boolean) => void,
	): HTMLButtonElement {
		const btn = parent.createEl('button', {
			cls: 'ag-chip-btn',
			text: label,
			attr: { type: 'button' },
		});
		let current = false;
		this.syncCallbacks.push((filter, settings) => {
			current = getter(settings, filter);
			btn.classList.toggle('is-active', current);
		});
		btn.addEventListener('click', () => {
			current = !current;
			btn.classList.toggle('is-active', current);
			onChange(current);
		});
		return btn;
	}

	private createSlider(
		parent: HTMLElement,
		label: string,
		min: number,
		max: number,
		step: number,
		getter: (s: AstraGraphSettings) => number,
		onChange: (val: number) => void,
	): void {
		const row = parent.createDiv({ cls: 'ag-slider-row' });
		const header = row.createDiv({ cls: 'ag-slider-header' });
		header.createSpan({ text: label });
		const valEl = header.createSpan({
			cls: 'ag-slider-val',
			text: '0',
		});

		const input = row.createEl('input', {
			cls: 'ag-slider-input',
			attr: {
				type: 'range',
				min: String(min),
				max: String(max),
				step: String(step),
			},
		});
		const formatVal = (v: number) => (Number.isInteger(step) ? String(v) : v.toFixed(2));
		this.syncCallbacks.push((_filter, settings) => {
			const v = getter(settings);
			input.value = String(v);
			valEl.setText(formatVal(v));
		});
		input.addEventListener('input', () => {
			const v = parseFloat(input.value);
			valEl.setText(formatVal(v));
			onChange(v);
		});
	}

	setDrawerOpen(open: boolean): void {
		this.drawerOpen = open;
		this.drawerEl.classList.toggle('is-collapsed', !open);
		this.drawerToggleBtn.classList.toggle('is-active', open);
	}

	setHotkeysOpen(open: boolean): void {
		this.hotkeysOpen = open;
		this.hotkeysCardEl.classList.toggle('is-collapsed', !open);
		this.hotkeysToggleBtn.classList.toggle('is-active', open);
	}

	toggleHotkeys(): void {
		this.setHotkeysOpen(!this.hotkeysOpen);
	}

	focusSearch(): void {
		if (!this.drawerOpen) {
			this.setDrawerOpen(true);
		}
		this.searchInputEl.focus();
		this.searchInputEl.select();
	}

	applyThemeVariables(theme: ThemePalette): void {
		this.rootEl.style.setProperty('--ag-hud-bg', theme.hudBg);
		this.rootEl.style.setProperty('--ag-hud-border', theme.hudBorder);
		this.rootEl.style.setProperty('--ag-accent', theme.accent);
		this.rootEl.style.setProperty('--ag-label', theme.labelColor);
		this.rootEl.style.setProperty('--ag-label-dim', theme.labelDimColor);
	}

	syncState(
		filter: GraphViewFilterState,
		settings: AstraGraphSettings,
		dim: GraphDimension,
		paused: boolean,
	): void {
		this.paused = paused;
		this.dim2dBtn.classList.toggle('is-active', dim === '2d');
		this.dim3dBtn.classList.toggle('is-active', dim === '3d');

		this.scopeBtn.dataset.scope = filter.scope;
		this.scopeBtn.empty();
		const scopeIcon = this.scopeBtn.createSpan({ cls: 'ag-scope-icon' });
		setIcon(scopeIcon, filter.scope === 'local' ? 'focus' : 'globe');
		this.scopeBtn.createSpan({
			text: filter.scope === 'local' ? 'Local' : 'Global',
		});
		setTooltip(
			this.scopeBtn,
			filter.scope === 'local'
				? 'Local graph (click for global)'
				: 'Global graph (click for local)',
		);

		this.localDepthRowEl.classList.toggle('is-hidden', filter.scope !== 'local');
		for (const [d, btn] of this.depthBtns.entries()) {
			btn.classList.toggle('is-active', filter.localDepth === d);
		}

		for (const [layoutId, btn] of this.layoutBtns.entries()) {
			btn.classList.toggle('is-active', settings.layoutMode === layoutId);
		}

		for (const [modeId, btn] of this.colorModeBtns.entries()) {
			btn.classList.toggle('is-active', settings.colorMode === modeId);
		}

		this.renderPresets(settings.viewPresets);

		for (const [id, btn] of this.themeBtns.entries()) {
			btn.classList.toggle('is-active', settings.theme === id);
		}

		this.pauseBtn.empty();
		setIcon(this.pauseBtn, this.paused ? 'play' : 'pause');
		setTooltip(this.pauseBtn, this.paused ? 'Resume physics (Space)' : 'Pause physics (Space)');
		this.pauseBtn.classList.toggle('is-active', this.paused);

		this.pillBarEl.classList.toggle('is-minimal', settings.minimalHud);
		this.telemetryEl.classList.toggle('is-hidden', !settings.showTelemetry);

		for (const syncFn of this.syncCallbacks) {
			syncFn(filter, settings);
		}
	}

	private renderPresets(presets: GraphViewPreset[]): void {
		this.presetListEl.empty();
		if (presets.length === 0) {
			this.presetListEl.createDiv({
				cls: 'ag-cluster-empty',
				text: 'Save layouts, themes, and filters as 1-click presets.',
			});
			return;
		}
		for (const preset of presets) {
			const pill = this.presetListEl.createDiv({ cls: 'ag-preset-pill' });
			const applyBtn = pill.createEl('button', {
				cls: 'ag-preset-apply',
				text: preset.name,
				attr: { type: 'button' },
			});
			applyBtn.addEventListener('click', () => this.callbacks.onApplyPreset(preset));

			const delBtn = pill.createEl('button', {
				cls: 'ag-search-clear',
				attr: { type: 'button', 'aria-label': 'Delete preset' },
			});
			setIcon(delBtn, 'x');
			delBtn.addEventListener('click', () => this.callbacks.onDeletePreset(preset.id));
		}
	}

	updateInspector(details: InspectorDetails | null): void {
		if (!details) {
			this.inspectorEl.classList.add('is-hidden');
			this.inspectorEl.empty();
			return;
		}

		const { node, headings, neighbors } = details;
		this.inspectorEl.empty();

		const head = this.inspectorEl.createDiv({ cls: 'ag-insp-head' });
		const dot = head.createSpan({ cls: 'ag-tip-dot' });
		dot.style.backgroundColor = node.color;
		dot.style.boxShadow = `0 0 10px ${node.color}`;
		head.createSpan({ cls: 'ag-insp-title', text: node.label });

		const shapeLabel =
			node.kind === 'tag'
				? 'Tag'
				: node.kind === 'unresolved'
					? 'Ghost'
					: node.shape === 'hex'
						? 'Hub'
						: node.shape === 'ring'
							? 'Daily'
							: 'Note';
		head.createSpan({ cls: 'ag-tip-badge', text: shapeLabel });

		const closeBtn = head.createEl('button', {
			cls: 'ag-search-clear',
			attr: { type: 'button', 'aria-label': 'Close inspector' },
		});
		setIcon(closeBtn, 'x');
		closeBtn.addEventListener('click', () => this.callbacks.onInspectorClose());

		if (node.folder) {
			this.inspectorEl.createDiv({ cls: 'ag-insp-meta', text: node.folder });
		}

		const dateTxt =
			node.ctime > 0 ? `Created ${new Date(node.ctime).toISOString().slice(0, 10)} · ` : '';
		this.inspectorEl.createDiv({
			cls: 'ag-insp-meta',
			text: `${dateTxt}${node.inDegree} in · ${node.outDegree} out`,
		});

		if (node.tags.length > 0 && node.kind === 'note') {
			const tagsEl = this.inspectorEl.createDiv({ cls: 'ag-tip-tags' });
			for (const t of node.tags.slice(0, 6)) {
				tagsEl.createSpan({ cls: 'ag-tip-tag', text: t });
			}
		}

		if (headings.length > 0) {
			const hSec = this.inspectorEl.createDiv({ cls: 'ag-insp-sec' });
			hSec.createDiv({ cls: 'ag-section-label', text: 'Headings' });
			const hList = hSec.createDiv({ cls: 'ag-insp-headings' });
			for (const h of headings.slice(0, 6)) {
				const hBtn = hList.createEl('button', {
					cls: 'ag-insp-heading-btn',
					text: `${'#'.repeat(h.level)} ${h.text}`,
					attr: { type: 'button' },
				});
				hBtn.addEventListener('click', () =>
					this.callbacks.onInspectorOpenHeading(node, h.text),
				);
			}
		}

		if (neighbors.length > 0) {
			const nSec = this.inspectorEl.createDiv({ cls: 'ag-insp-sec' });
			nSec.createDiv({
				cls: 'ag-section-label',
				text: `Connections (${neighbors.length})`,
			});
			const nList = nSec.createDiv({ cls: 'ag-insp-neighbors' });
			for (const nb of neighbors.slice(0, 8)) {
				const btn = nList.createEl('button', {
					cls: 'ag-chip-btn',
					attr: { type: 'button' },
				});
				const nbDot = btn.createSpan({ cls: 'ag-cluster-dot' });
				nbDot.style.backgroundColor = nb.color;
				btn.createSpan({ text: nb.label });
				btn.addEventListener('click', () => this.callbacks.onInspectorSelectNeighbor(nb));
			}
		}

		const actions = this.inspectorEl.createDiv({ cls: 'ag-insp-actions' });
		if (node.kind === 'note' || node.kind === 'unresolved') {
			const openBtn = actions.createEl('button', {
				cls: 'ag-chip-btn is-active',
				text: node.kind === 'note' ? 'Open' : 'Create',
				attr: { type: 'button' },
			});
			openBtn.addEventListener('click', () => this.callbacks.onInspectorOpenNote(node));

			const splitBtn = actions.createEl('button', {
				cls: 'ag-chip-btn',
				text: 'Split',
				attr: { type: 'button' },
			});
			splitBtn.addEventListener('click', () => this.callbacks.onInspectorSplitOpen(node));
		}
		if (node.kind === 'note') {
			const localBtn = actions.createEl('button', {
				cls: 'ag-chip-btn',
				text: 'Local',
				attr: { type: 'button' },
			});
			localBtn.addEventListener('click', () => this.callbacks.onInspectorLocalGraph(node));
		}
		const traceBtn = actions.createEl('button', {
			cls: 'ag-chip-btn',
			text: 'Trace path',
			attr: { type: 'button' },
		});
		traceBtn.addEventListener('click', () => this.callbacks.onInspectorTracePath(node));

		this.inspectorEl.classList.remove('is-hidden');
	}

	updatePathBanner(message: string | null): void {
		if (!message) {
			this.pathBannerEl.classList.add('is-hidden');
			this.pathBannerEl.empty();
			return;
		}
		this.pathBannerEl.empty();
		const iconEl = this.pathBannerEl.createSpan({ cls: 'ag-scope-icon' });
		setIcon(iconEl, 'git-branch');
		this.pathBannerEl.createSpan({ cls: 'ag-path-text', text: message });
		const closeBtn = this.pathBannerEl.createEl('button', {
			cls: 'ag-search-clear',
			attr: { type: 'button', 'aria-label': 'Clear path' },
		});
		setIcon(closeBtn, 'x');
		closeBtn.addEventListener('click', () => this.callbacks.onClearPath());
		this.pathBannerEl.classList.remove('is-hidden');
	}

	updateReplayBar(
		active: boolean,
		playing: boolean,
		progress: number,
		dateLabel: string,
	): void {
		this.replayBarEl.classList.toggle('is-hidden', !active);
		if (!active) return;
		this.replayPlayBtn.empty();
		setIcon(this.replayPlayBtn, playing ? 'pause' : 'play');
		this.replayRangeEl.value = String(progress);
		this.replayDateEl.setText(dateLabel);
	}

	updateClusters(clusters: ClusterInfo[], activeTagFilter: string | null): void {
		this.clusterListEl.empty();
		if (clusters.length === 0) {
			this.clusterListEl.createDiv({
				cls: 'ag-cluster-empty',
				text: 'Add #tags to notes to form glowing clusters.',
			});
			return;
		}

		const visibleClusters = clusters.slice(0, 14);
		for (const c of visibleClusters) {
			const chip = this.clusterListEl.createEl('button', {
				cls: `ag-cluster-chip ${activeTagFilter === c.tag ? 'is-active' : ''}`,
				attr: { type: 'button' },
			});
			const dot = chip.createSpan({ cls: 'ag-cluster-dot' });
			dot.style.backgroundColor = c.color;
			dot.style.boxShadow = `0 0 8px ${c.color}`;
			chip.createSpan({ cls: 'ag-cluster-name', text: c.tag });
			chip.createSpan({ cls: 'ag-cluster-count', text: String(c.nodeIds.length) });

			chip.addEventListener('mouseenter', () => this.callbacks.onClusterHover(c.tag));
			chip.addEventListener('mouseleave', () => this.callbacks.onClusterHover(null));
			chip.addEventListener('click', () => {
				const next = activeTagFilter === c.tag ? null : c.tag;
				this.callbacks.onFilterChange({ activeTagFilter: next });
			});
		}
	}

	updateTelemetry(data: GraphData, dim: GraphDimension, filter: GraphViewFilterState): void {
		const clusterCount = data.clusters.filter((c) => c.nodeIds.length >= 2).length;
		const scopeLabel = filter.scope === 'local' ? `LOCAL ${filter.localDepth}H` : 'GLOBAL';
		this.telemetryEl.setText(
			`${data.nodes.length} NODES · ${data.edges.length} LINKS · ${clusterCount} CLUSTERS · ${dim.toUpperCase()} · ${scopeLabel}`,
		);
	}

	updateTooltip(
		node: GraphNode | null,
		sx: number,
		sy: number,
		viewportWidth: number,
		viewportHeight: number,
		previewHeadings: PreviewHeadingItem[] | null = null,
		showHoverWait = false,
	): void {
		if (!node) {
			this.tooltipEl.classList.add('is-hidden');
			this.tooltipEl.classList.remove('has-preview');
			return;
		}

		const hasPreview = previewHeadings !== null;
		this.tooltipEl.classList.toggle('has-preview', hasPreview);
		this.tooltipEl.empty();

		if (showHoverWait && !hasPreview && node.kind === 'note') {
			const bar = this.tooltipEl.createDiv({ cls: 'ag-tip-progress' });
			bar.createDiv({ cls: 'ag-tip-progress-fill' });
		}

		const header = this.tooltipEl.createDiv({ cls: 'ag-tip-header' });
		const dot = header.createSpan({ cls: 'ag-tip-dot' });
		dot.style.backgroundColor = node.color;
		dot.style.boxShadow = `0 0 10px ${node.color}`;
		header.createSpan({ cls: 'ag-tip-title', text: node.label });

		if (node.isActive) {
			header.createSpan({ cls: 'ag-tip-badge', text: 'Active' });
		} else if (node.kind === 'unresolved') {
			header.createSpan({ cls: 'ag-tip-badge is-dim', text: 'Unresolved' });
		} else if (node.kind === 'tag') {
			header.createSpan({ cls: 'ag-tip-badge', text: 'Tag' });
		} else if (node.pinned) {
			header.createSpan({ cls: 'ag-tip-badge', text: 'Pinned' });
		}

		if (node.folder) {
			this.tooltipEl.createDiv({ cls: 'ag-tip-path', text: node.folder });
		}

		const stats = this.tooltipEl.createDiv({ cls: 'ag-tip-stats' });
		stats.setText(
			node.kind === 'note'
				? `${node.inDegree} in · ${node.outDegree} out · Ctrl+Click open`
				: `${node.inDegree} in · ${node.outDegree} out`,
		);

		if (node.tags.length > 0 && node.kind === 'note') {
			const tagRow = this.tooltipEl.createDiv({ cls: 'ag-tip-tags' });
			for (const t of node.tags.slice(0, 5)) {
				tagRow.createSpan({ cls: 'ag-tip-tag', text: t });
			}
		}

		if (previewHeadings !== null) {
			const previewEl = this.tooltipEl.createDiv({ cls: 'ag-tip-preview' });
			if (previewHeadings.length === 0) {
				previewEl.createDiv({
					cls: 'ag-tip-preview-empty',
					text: 'No headings or subheadings',
				});
			} else {
				let minLevel = 6;
				for (const h of previewHeadings) {
					if (h.level < minLevel) minLevel = h.level;
				}
				for (const h of previewHeadings.slice(0, 12)) {
					const row = previewEl.createDiv({ cls: 'ag-tip-heading-row' });
					row.style.paddingLeft = `${Math.max(0, h.level - minLevel) * 10}px`;
					row.createSpan({ cls: 'ag-tip-heading-lvl', text: `H${h.level}` });
					row.createSpan({ cls: 'ag-tip-heading-text', text: h.text });
				}
				if (previewHeadings.length > 12) {
					previewEl.createDiv({
						cls: 'ag-tip-preview-empty',
						text: `+${previewHeadings.length - 12} more headings`,
					});
				}
			}
		}

		this.tooltipEl.classList.remove('is-hidden');

		const pad = 14;
		const tipW = hasPreview ? Math.min(310, viewportWidth - pad * 2) : 248;
		const tipH = hasPreview ? Math.min(260, viewportHeight - pad * 2) : 104;
		const left = Math.min(viewportWidth - tipW - pad, Math.max(pad, sx + 16));
		const top = Math.min(viewportHeight - tipH - pad, Math.max(pad, sy - 14));
		this.tooltipEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
	}
}
