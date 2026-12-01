/**
 * Default plugin configuration values and view identifiers.
 */
import { LumenGraphSettings } from './types';

/** Default configuration applied on first load or reset. */
export const DEFAULT_SETTINGS: LumenGraphSettings = {
	theme: 'quantum-cyan',
	customAccentColor: '#00f0ff',
	useCustomAccent: false,
	defaultDimension: '2d',
	layoutMode: 'force',
	colorMode: 'clusters',
	defaultLocalDepth: 2,
	followActiveNote: true,
	minimalHud: false,
	showTelemetry: true,
	showMinimapGrid: true,
	showStarfield: true,

	glowIntensity: 1.25,
	nodeSizeScale: 1.0,
	labelFadeZoom: 0.55,
	alwaysShowActiveLabel: true,
	showHubRings: true,
	twoHopHover: true,
	customNodeShapes: true,
	avoidLabelOverlap: true,
	showOrphans: true,
	showUnresolved: true,
	showTagNodes: false,
	showUnlinkedMentions: false,

	showArrows: true,
	arrowSize: 1.0,
	animatePulses: true,
	adaptivePulseSpeed: true,
	pulseSpeed: 1.0,
	pulseDensity: 1,
	curvedLinks: true,
	linkOpacity: 0.28,

	clusterByTags: true,
	clusterStrength: 0.45,
	showClusterNebulae: true,
	showClusterLabels: true,
	colorGroups: [],

	fov3d: 720,
	depthFog3d: 0.65,
	autoOrbit3d: false,
	autoOrbitSpeed: 0.25,

	repulsionForce: 260,
	linkDistance: 105,
	centerGravity: 0.045,
	physicsDamping: 0.86,

	enableHoverPreview: true,
	viewPresets: [],
};

export const VIEW_TYPE_LUMEN_GRAPH = 'lumen-graph-view';
export const HOVER_LINK_SOURCE_ID = 'lumen-graph';
