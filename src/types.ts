/**
 * Shared TypeScript interfaces and domain types for graph nodes, edges,
 * clusters, camera state, theme palettes, and persisted plugin settings.
 */
import { TFile } from 'obsidian';

/** Supported futuristic visual theme identifiers. */
export type ThemeId =
	| 'quantum-cyan'
	| 'nebula-violet'
	| 'solaris-amber'
	| 'emerald-matrix'
	| 'crimson-neon'
	| 'arctic-aurora'
	| 'monochrome-holo'
	| 'obsidian-adaptive';

export type GraphDimension = '2d' | '3d';
export type GraphScope = 'global' | 'local';
export type GraphLayoutMode = 'force' | 'orbital' | 'galaxy' | 'helix' | 'solar' | 'sphere';
export type GraphColorMode = 'clusters' | 'recency' | 'centrality' | 'length';
export type NodeKind = 'note' | 'unresolved' | 'tag';
export type NodeShape = 'orb' | 'hex' | 'ring' | 'diamond';
export type EdgeKind = 'resolved' | 'unresolved' | 'tag' | 'frontmatter' | 'suggested';

export interface ColorGroupRule {
	id: string;
	query: string;
	color: string;
	enabled: boolean;
}

export interface GraphViewPreset {
	id: string;
	name: string;
	dimension: GraphDimension;
	layoutMode: GraphLayoutMode;
	theme: ThemeId;
	colorMode: GraphColorMode;
	scope: GraphScope;
	searchQuery: string;
	activeTagFilter: string | null;
}

export interface LumenGraphSettings {
	theme: ThemeId;
	customAccentColor: string;
	useCustomAccent: boolean;
	defaultDimension: GraphDimension;
	layoutMode: GraphLayoutMode;
	colorMode: GraphColorMode;
	defaultLocalDepth: number;
	followActiveNote: boolean;
	minimalHud: boolean;
	showTelemetry: boolean;
	showMinimapGrid: boolean;
	showStarfield: boolean;

	// Glow & nodes
	glowIntensity: number;
	nodeSizeScale: number;
	labelFadeZoom: number;
	alwaysShowActiveLabel: boolean;
	showHubRings: boolean;
	twoHopHover: boolean;
	customNodeShapes: boolean;
	avoidLabelOverlap: boolean;
	showOrphans: boolean;
	showUnresolved: boolean;
	showTagNodes: boolean;
	showUnlinkedMentions: boolean;

	// Links & animated arrows
	showArrows: boolean;
	arrowSize: number;
	animatePulses: boolean;
	adaptivePulseSpeed: boolean;
	pulseSpeed: number;
	pulseDensity: number;
	curvedLinks: boolean;
	linkOpacity: number;

	// Tag clusters
	clusterByTags: boolean;
	clusterStrength: number;
	showClusterNebulae: boolean;
	showClusterLabels: boolean;
	colorGroups: ColorGroupRule[];

	// 3D & Camera
	fov3d: number;
	depthFog3d: number;
	autoOrbit3d: boolean;
	autoOrbitSpeed: number;

	// Physics
	repulsionForce: number;
	linkDistance: number;
	centerGravity: number;
	physicsDamping: number;

	// Interactivity
	enableHoverPreview: boolean;
	viewPresets: GraphViewPreset[];
}

export interface GraphNode {
	id: string;
	label: string;
	path: string;
	folder: string;
	kind: NodeKind;
	shape: NodeShape;
	file: TFile | null;
	ctime: number;
	mtime: number;
	size: number;
	centrality: number;
	tags: string[];
	primaryTag: string | null;
	clusterId: string | null;
	color: string;
	degree: number;
	inDegree: number;
	outDegree: number;
	radius: number;
	x: number;
	y: number;
	z: number;
	vx: number;
	vy: number;
	vz: number;
	pinned: boolean;
	isActive: boolean;
	matchesSearch: boolean;
}

export interface GraphEdge {
	id: string;
	sourceId: string;
	targetId: string;
	source: GraphNode;
	target: GraphNode;
	kind: EdgeKind;
	weight: number;
	curveOffset: number;
	phase: number;
	bidirectional: boolean;
}

export interface ClusterInfo {
	id: string;
	tag: string;
	color: string;
	nodeIds: string[];
	cx: number;
	cy: number;
	cz: number;
	radius: number;
}

export interface GraphData {
	nodes: GraphNode[];
	edges: GraphEdge[];
	nodeMap: Map<string, GraphNode>;
	clusters: ClusterInfo[];
	activeFilePath: string | null;
}

export interface GraphViewFilterState {
	searchQuery: string;
	scope: GraphScope;
	localDepth: number;
	showOrphans: boolean;
	showUnresolved: boolean;
	showTagNodes: boolean;
	activeTagFilter: string | null;
	followActiveNote: boolean;
	localAnchorPath: string | null;
	timelineCutoff: number | null;
}

export interface CameraState {
	// 2D camera
	panX: number;
	panY: number;
	zoom: number;
	targetPanX: number;
	targetPanY: number;
	targetZoom: number;

	// 3D orbital camera
	yaw: number;
	pitch: number;
	distance: number;
	targetDistance: number;
	targetX: number;
	targetY: number;
	targetZ: number;
	goalTargetX: number;
	goalTargetY: number;
	goalTargetZ: number;
	vyaw: number;
	vpitch: number;
	vdistance: number;
}

export interface DragLinkPreview {
	sourceNodeId: string;
	cursorX: number;
	cursorY: number;
	targetNodeId: string | null;
}

export interface LassoSelectionRect {
	x1: number;
	y1: number;
	x2: number;
	y2: number;
}

export interface ThemePalette {
	id: ThemeId;
	name: string;
	description: string;
	isLight: boolean;
	bgTop: string;
	bgBottom: string;
	bgRadial: string;
	gridColor: string;
	nodeDefault: string;
	nodeActive: string;
	nodeIncoming: string;
	nodeTag: string;
	nodeUnresolved: string;
	linkDefault: string;
	linkHighlight: string;
	pulseColor: string;
	labelColor: string;
	labelDimColor: string;
	hudBg: string;
	hudBorder: string;
	accent: string;
	clusterPalette: string[];
}
