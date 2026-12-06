/**
 * Curated futuristic color palettes and color conversion/hashing utilities.
 * Supports 7 fixed dark themes plus an adaptive theme synced to Obsidian CSS variables.
 */
import { AstraGraphSettings, ThemeId, ThemePalette } from '../types';

/** Built-in theme definitions keyed by ThemeId. */
export const GRAPH_THEMES: Record<ThemeId, ThemePalette> = {
	'quantum-cyan': {
		id: 'quantum-cyan',
		name: 'Quantum cyan',
		description: 'Deep obsidian void with electric cyan, ice blue, and neon indigo harmonics.',
		isLight: false,
		bgTop: '#04070f',
		bgBottom: '#070d1b',
		bgRadial: 'rgba(0, 240, 255, 0.08)',
		gridColor: 'rgba(56, 189, 248, 0.075)',
		nodeDefault: '#38bdf8',
		nodeActive: '#00f5d4',
		nodeIncoming: '#a78bfa',
		nodeTag: '#a78bfa',
		nodeUnresolved: '#475569',
		linkDefault: '#38bdf8',
		linkHighlight: '#00f0ff',
		pulseColor: '#e0faff',
		labelColor: '#e2e8f0',
		labelDimColor: '#64748b',
		hudBg: 'rgba(7, 13, 27, 0.72)',
		hudBorder: 'rgba(56, 189, 248, 0.24)',
		accent: '#00f0ff',
		clusterPalette: ['#00f0ff', '#818cf8', '#00f5d4', '#38bdf8', '#f472b6', '#60a5fa', '#2dd4bf', '#c084fc'],
	},
	'nebula-violet': {
		id: 'nebula-violet',
		name: 'Nebula violet',
		description: 'Cosmic plum darkness illuminated by ultraviolet, magenta, and starlight beams.',
		isLight: false,
		bgTop: '#070410',
		bgBottom: '#110820',
		bgRadial: 'rgba(192, 132, 252, 0.09)',
		gridColor: 'rgba(192, 132, 252, 0.075)',
		nodeDefault: '#c084fc',
		nodeActive: '#f472b6',
		nodeIncoming: '#38bdf8',
		nodeTag: '#60a5fa',
		nodeUnresolved: '#5b4b73',
		linkDefault: '#a855f7',
		linkHighlight: '#f472b6',
		pulseColor: '#fdf4ff',
		labelColor: '#f3e8ff',
		labelDimColor: '#7e6b99',
		hudBg: 'rgba(14, 8, 28, 0.74)',
		hudBorder: 'rgba(192, 132, 252, 0.26)',
		accent: '#d946ef',
		clusterPalette: ['#d946ef', '#818cf8', '#f472b6', '#a78bfa', '#38bdf8', '#fb7185', '#c084fc', '#22d3ee'],
	},
	'solaris-amber': {
		id: 'solaris-amber',
		name: 'Solaris amber',
		description: 'Warm carbon canvas with molten gold, ember orange, and champagne nodes.',
		isLight: false,
		bgTop: '#0a0704',
		bgBottom: '#150e07',
		bgRadial: 'rgba(251, 191, 36, 0.08)',
		gridColor: 'rgba(251, 191, 36, 0.065)',
		nodeDefault: '#fbbf24',
		nodeActive: '#fb7185',
		nodeIncoming: '#38bdf8',
		nodeTag: '#38bdf8',
		nodeUnresolved: '#6b5b47',
		linkDefault: '#f59e0b',
		linkHighlight: '#fde68a',
		pulseColor: '#fffbeb',
		labelColor: '#fef3c7',
		labelDimColor: '#8c7456',
		hudBg: 'rgba(20, 14, 7, 0.74)',
		hudBorder: 'rgba(251, 191, 36, 0.25)',
		accent: '#fbbf24',
		clusterPalette: ['#fbbf24', '#fb923c', '#f43f5e', '#facc15', '#2dd4bf', '#a78bfa', '#fde047', '#fb7185'],
	},
	'emerald-matrix': {
		id: 'emerald-matrix',
		name: 'Emerald matrix',
		description: 'Abyssal cyber-dark backdrop with phosphor mint, teal, and bio-lime signals.',
		isLight: false,
		bgTop: '#030906',
		bgBottom: '#06130d',
		bgRadial: 'rgba(16, 185, 129, 0.08)',
		gridColor: 'rgba(52, 211, 153, 0.065)',
		nodeDefault: '#34d399',
		nodeActive: '#22d3ee',
		nodeIncoming: '#a3e635',
		nodeTag: '#a3e635',
		nodeUnresolved: '#3e5c4e',
		linkDefault: '#10b981',
		linkHighlight: '#6ee7b7',
		pulseColor: '#ecfdf5',
		labelColor: '#d1fae5',
		labelDimColor: '#56806c',
		hudBg: 'rgba(5, 17, 11, 0.74)',
		hudBorder: 'rgba(52, 211, 153, 0.24)',
		accent: '#10b981',
		clusterPalette: ['#10b981', '#2dd4bf', '#a3e635', '#38bdf8', '#34d399', '#fbbf24', '#22d3ee', '#4ade80'],
	},
	'crimson-neon': {
		id: 'crimson-neon',
		name: 'Crimson neon',
		description: 'Obsidian night lit by laser rose, cyber coral, and electric cyan counter-pulses.',
		isLight: false,
		bgTop: '#090306',
		bgBottom: '#14060d',
		bgRadial: 'rgba(244, 63, 94, 0.09)',
		gridColor: 'rgba(251, 113, 133, 0.065)',
		nodeDefault: '#fb7185',
		nodeActive: '#22d3ee',
		nodeIncoming: '#f59e0b',
		nodeTag: '#c084fc',
		nodeUnresolved: '#6b4450',
		linkDefault: '#f43f5e',
		linkHighlight: '#fda4af',
		pulseColor: '#fff1f2',
		labelColor: '#ffe4e6',
		labelDimColor: '#8f5a67',
		hudBg: 'rgba(20, 6, 12, 0.75)',
		hudBorder: 'rgba(244, 63, 94, 0.26)',
		accent: '#f43f5e',
		clusterPalette: ['#f43f5e', '#fb923c', '#22d3ee', '#c084fc', '#fb7185', '#facc15', '#38bdf8', '#e879f9'],
	},
	'arctic-aurora': {
		id: 'arctic-aurora',
		name: 'Arctic aurora',
		description: 'Polar midnight canvas with glacier blue, aurora teal, and northern violet.',
		isLight: false,
		bgTop: '#02070f',
		bgBottom: '#061424',
		bgRadial: 'rgba(45, 212, 191, 0.085)',
		gridColor: 'rgba(96, 165, 250, 0.065)',
		nodeDefault: '#2dd4bf',
		nodeActive: '#93c5fd',
		nodeIncoming: '#a78bfa',
		nodeTag: '#818cf8',
		nodeUnresolved: '#465e73',
		linkDefault: '#38bdf8',
		linkHighlight: '#5eead4',
		pulseColor: '#f0fdfa',
		labelColor: '#e0f2fe',
		labelDimColor: '#6485a3',
		hudBg: 'rgba(5, 16, 30, 0.74)',
		hudBorder: 'rgba(45, 212, 191, 0.25)',
		accent: '#2dd4bf',
		clusterPalette: ['#2dd4bf', '#60a5fa', '#a78bfa', '#34d399', '#38bdf8', '#818cf8', '#f472b6', '#5eead4'],
	},
	'monochrome-holo': {
		id: 'monochrome-holo',
		name: 'Monochrome holo',
		description: 'Ultra-minimal architectural silver, pure white glow, and graphite precision.',
		isLight: false,
		bgTop: '#060709',
		bgBottom: '#0d1015',
		bgRadial: 'rgba(226, 232, 240, 0.06)',
		gridColor: 'rgba(203, 213, 225, 0.055)',
		nodeDefault: '#e2e8f0',
		nodeActive: '#38bdf8',
		nodeIncoming: '#94a3b8',
		nodeTag: '#94a3b8',
		nodeUnresolved: '#475569',
		linkDefault: '#94a3b8',
		linkHighlight: '#ffffff',
		pulseColor: '#ffffff',
		labelColor: '#f8fafc',
		labelDimColor: '#64748b',
		hudBg: 'rgba(12, 14, 18, 0.76)',
		hudBorder: 'rgba(226, 232, 240, 0.2)',
		accent: '#f8fafc',
		clusterPalette: ['#f8fafc', '#94a3b8', '#38bdf8', '#cbd5e1', '#e2e8f0', '#60a5fa', '#a5b4fc', '#64748b'],
	},
	'obsidian-adaptive': {
		id: 'obsidian-adaptive',
		name: 'Obsidian adaptive',
		description: 'Automatically adapts to your active Obsidian theme colors and accent.',
		isLight: false,
		bgTop: '#0d0f14',
		bgBottom: '#13161d',
		bgRadial: 'rgba(124, 58, 237, 0.08)',
		gridColor: 'rgba(148, 163, 184, 0.07)',
		nodeDefault: '#8b5cf6',
		nodeActive: '#22d3ee',
		nodeIncoming: '#ec4899',
		nodeTag: '#ec4899',
		nodeUnresolved: '#64748b',
		linkDefault: '#8b5cf6',
		linkHighlight: '#c4b5fd',
		pulseColor: '#ffffff',
		labelColor: '#e2e8f0',
		labelDimColor: '#64748b',
		hudBg: 'rgba(18, 20, 28, 0.78)',
		hudBorder: 'rgba(139, 92, 246, 0.28)',
		accent: '#8b5cf6',
		clusterPalette: ['#8b5cf6', '#38bdf8', '#ec4899', '#10b981', '#f59e0b', '#6366f1', '#14b8a6', '#f43f5e'],
	},
};

export const THEME_LIST: ThemePalette[] = Object.values(GRAPH_THEMES);

export interface RgbColor {
	r: number;
	g: number;
	b: number;
}

const rgbCache = new Map<string, RgbColor>();

/** Parses hex or rgb/rgba CSS color strings into cached RGB components. */
export function parseColorToRgb(color: string): RgbColor {
	const cached = rgbCache.get(color);
	if (cached) return cached;

	const trimmed = color.trim();
	let result: RgbColor = { r: 56, g: 189, b: 248 };

	if (trimmed.startsWith('#')) {
		let hex = trimmed.slice(1);
		if (hex.length === 3) {
			hex = hex
				.split('')
				.map((ch) => ch + ch)
				.join('');
		}
		if (hex.length >= 6) {
			const r = parseInt(hex.slice(0, 2), 16);
			const g = parseInt(hex.slice(2, 4), 16);
			const b = parseInt(hex.slice(4, 6), 16);
			if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
				result = { r, g, b };
			}
		}
	} else {
		const match = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
		if (match && match[1] && match[2] && match[3]) {
			result = {
				r: Math.min(255, Math.max(0, Number(match[1]))),
				g: Math.min(255, Math.max(0, Number(match[2]))),
				b: Math.min(255, Math.max(0, Number(match[3]))),
			};
		}
	}

	rgbCache.set(color, result);
	return result;
}

/** Formats any supported CSS color with the specified clamped alpha channel. */
export function rgba(color: string, alpha: number): string {
	const { r, g, b } = parseColorToRgb(color);
	const clamped = Math.max(0, Math.min(1, alpha));
	return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(3)})`;
}

/** Converts RGB channels into a 6-digit hex color string. */
export function rgbToHex(r: number, g: number, b: number): string {
	const toHex = (n: number) =>
		Math.max(0, Math.min(255, Math.round(n)))
			.toString(16)
			.padStart(2, '0');
	return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Linearly interpolates between two CSS colors by factor t in [0, 1]. */
export function mixColors(colorA: string, colorB: string, t: number): string {
	const a = parseColorToRgb(colorA);
	const b = parseColorToRgb(colorB);
	const k = Math.max(0, Math.min(1, t));
	return rgbToHex(a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k);
}

/** Deterministic FNV-1a 32-bit unsigned hash used for stable tag colors and phases. */
export function hashString(input: string): number {
	let h = 2166136261;
	for (let i = 0; i < input.length; i++) {
		h ^= input.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

/** Maps a #tag string deterministically to a harmonic color from the active palette. */
export function getClusterColor(tag: string, palette: ThemePalette): string {
	const list = palette.clusterPalette;
	if (list.length === 0) return palette.accent;
	const idx = hashString(tag.toLowerCase()) % list.length;
	return list[idx] ?? palette.accent;
}

function readObsidianCssColor(varName: string, fallback: string): string {
	if (typeof activeDocument === 'undefined') return fallback;
	const styles = getComputedStyle(activeDocument.body);
	const val = styles.getPropertyValue(varName).trim();
	if (!val) return fallback;
	if (val.startsWith('#') || val.startsWith('rgb')) return val;
	return fallback;
}

/** Resolves the active ThemePalette, applying Obsidian Adaptive CSS vars and custom accent overrides. */
export function resolveTheme(settings: AstraGraphSettings): ThemePalette {
	const base = GRAPH_THEMES[settings.theme] ?? GRAPH_THEMES['quantum-cyan'];
	const theme: ThemePalette = { ...base, clusterPalette: [...base.clusterPalette] };

	if (settings.theme === 'obsidian-adaptive') {
		const isLight =
			typeof activeDocument !== 'undefined' &&
			activeDocument.body.classList.contains('theme-light');
		const bgPrimary = readObsidianCssColor('--background-primary', isLight ? '#f4f6fa' : '#0e1017');
		const bgSecondary = readObsidianCssColor('--background-secondary', isLight ? '#e8edf5' : '#141722');
		const textNormal = readObsidianCssColor('--text-normal', isLight ? '#1e293b' : '#e2e8f0');
		const textMuted = readObsidianCssColor('--text-muted', isLight ? '#64748b' : '#94a3b8');
		const accent = readObsidianCssColor('--interactive-accent', '#7c3aed');

		theme.isLight = isLight;
		theme.bgTop = bgPrimary;
		theme.bgBottom = bgSecondary;
		theme.bgRadial = rgba(accent, isLight ? 0.08 : 0.11);
		theme.gridColor = rgba(textMuted, isLight ? 0.09 : 0.06);
		theme.nodeDefault = accent;
		theme.nodeActive = isLight ? '#0284c7' : '#22d3ee';
		theme.linkDefault = mixColors(accent, textMuted, 0.35);
		theme.linkHighlight = accent;
		theme.pulseColor = isLight ? accent : '#ffffff';
		theme.labelColor = textNormal;
		theme.labelDimColor = textMuted;
		theme.hudBg = rgba(bgSecondary, 0.8);
		theme.hudBorder = rgba(accent, 0.28);
		theme.accent = accent;
	}

	if (settings.useCustomAccent && settings.customAccentColor) {
		const custom = settings.customAccentColor;
		theme.accent = custom;
		theme.nodeDefault = custom;
		theme.linkHighlight = custom;
		theme.bgRadial = rgba(custom, 0.09);
		theme.hudBorder = rgba(custom, 0.28);
		if (theme.clusterPalette.length > 0) {
			theme.clusterPalette[0] = custom;
		}
	}

	return theme;
}
