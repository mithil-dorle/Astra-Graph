/**
 * Dedicated Obsidian PluginSettingTab for configuring themes, glow, animated links,
 * tag cluster rules, 3D orbital camera parameters, physics tuning, and interaction options.
 */
import { App, Plugin, PluginSettingTab, Setting } from 'obsidian';
import { DEFAULT_SETTINGS } from '../settings';
import { THEME_LIST } from '../graph/themes';
import {
	LumenGraphSettings,
	ColorGroupRule,
	GraphColorMode,
	GraphDimension,
	GraphLayoutMode,
	ThemeId,
} from '../types';

export interface SettingsPluginHost extends Plugin {
	settings: LumenGraphSettings;
	updateSettings: (patch: Partial<LumenGraphSettings>) => Promise<void>;
	resetSettings: () => Promise<void>;
}

/** Settings tab rendered under Settings → Lumen-Graph. */
export class LumenGraphSettingTab extends PluginSettingTab {
	private host: SettingsPluginHost;

	constructor(app: App, plugin: SettingsPluginHost) {
		super(app, plugin);
		this.host = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		// Theme & Appearance
		new Setting(containerEl).setName('Theme and appearance').setHeading();

		const swatchRow = containerEl.createDiv({ cls: 'ag-settings-swatches' });
		for (const theme of THEME_LIST) {
			const card = swatchRow.createEl('button', {
				cls: `ag-swatch-card ${this.host.settings.theme === theme.id ? 'is-active' : ''}`,
				attr: { type: 'button' },
			});
			const preview = card.createDiv({ cls: 'ag-swatch-preview' });
			preview.style.background = `linear-gradient(135deg, ${theme.bgTop}, ${theme.bgBottom})`;
			const orb = preview.createSpan({ cls: 'ag-swatch-orb' });
			orb.style.backgroundColor = theme.accent;
			orb.style.boxShadow = `0 0 12px ${theme.accent}`;

			card.createDiv({ cls: 'ag-swatch-name', text: theme.name });
			card.addEventListener('click', () => {
				void this.host.updateSettings({ theme: theme.id }).then(() => this.display());
			});
		}

		new Setting(containerEl)
			.setName('Color theme')
			.setDesc('Select the visual palette for the graph canvas, glow halos, and overlay.')
			.addDropdown((drop) => {
				for (const t of THEME_LIST) {
					drop.addOption(t.id, t.name);
				}
				drop.setValue(this.host.settings.theme);
				drop.onChange(async (value) => {
					await this.host.updateSettings({ theme: value as ThemeId });
					this.display();
				});
			});

		new Setting(containerEl)
			.setName('Use custom accent color')
			.setDesc('Override the primary node and highlight glow with a custom color.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.useCustomAccent).onChange(async (val) => {
					await this.host.updateSettings({ useCustomAccent: val });
				}),
			);

		new Setting(containerEl)
			.setName('Custom accent color')
			.setDesc('Accent color applied when custom accent override is enabled.')
			.addColorPicker((picker) =>
				picker.setValue(this.host.settings.customAccentColor).onChange(async (val) => {
					await this.host.updateSettings({ customAccentColor: val });
				}),
			);

		new Setting(containerEl)
			.setName('Minimal toolbar mode')
			.setDesc('Reduce the floating toolbar to ultra-compact transparency until hovered.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.minimalHud).onChange(async (val) => {
					await this.host.updateSettings({ minimalHud: val });
				}),
			);

		new Setting(containerEl)
			.setName('Show corner telemetry')
			.setDesc('Display node, link, and cluster counts in the bottom-left corner.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.showTelemetry).onChange(async (val) => {
					await this.host.updateSettings({ showTelemetry: val });
				}),
			);

		new Setting(containerEl)
			.setName('Show spatial background grid')
			.setDesc('Render a subtle planar dot matrix or orbital polar horizon ring behind the graph.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.showMinimapGrid).onChange(async (val) => {
					await this.host.updateSettings({ showMinimapGrid: val });
				}),
			);

		new Setting(containerEl)
			.setName('Show parallax starfield')
			.setDesc('Render subtle drifting cosmic micro-particles with camera parallax.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.showStarfield).onChange(async (val) => {
					await this.host.updateSettings({ showStarfield: val });
				}),
			);

		new Setting(containerEl)
			.setName('Layout geometry')
			.setDesc('Choose how nodes arrange themselves across space.')
			.addDropdown((drop) =>
				drop
					.addOption('force', 'Constellation (force)')
					.addOption('orbital', 'Orbital rings')
					.addOption('galaxy', 'Tag galaxy')
					.addOption('helix', 'Double helix')
					.addOption('solar', 'Solar systems')
					.addOption('sphere', 'Neural sphere')
					.setValue(this.host.settings.layoutMode)
					.onChange(async (val) => {
						await this.host.updateSettings({ layoutMode: val as GraphLayoutMode });
					}),
			);

		new Setting(containerEl)
			.setName('Node color mode')
			.setDesc('Color nodes by tag clusters, edit recency, bridge centrality, or note length.')
			.addDropdown((drop) =>
				drop
					.addOption('clusters', 'Tag clusters')
					.addOption('recency', 'Recency heatmap')
					.addOption('centrality', 'Bridge centrality')
					.addOption('length', 'Note length')
					.setValue(this.host.settings.colorMode)
					.onChange(async (val) => {
						await this.host.updateSettings({ colorMode: val as GraphColorMode });
					}),
			);

		// Nodes & Glow
		new Setting(containerEl).setName('Glowing nodes and labels').setHeading();

		new Setting(containerEl)
			.setName('Node glow intensity')
			.setDesc('Control the bloom radius and luminance around each node.')
			.addSlider((slider) =>
				slider
					.setLimits(0, 2.2, 0.05)
					.setValue(this.host.settings.glowIntensity)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ glowIntensity: val });
					}),
			);

		new Setting(containerEl)
			.setName('Node size scale')
			.setDesc('Scale node radius relative to link degree.')
			.addSlider((slider) =>
				slider
					.setLimits(0.5, 2.0, 0.05)
					.setValue(this.host.settings.nodeSizeScale)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ nodeSizeScale: val });
					}),
			);

		new Setting(containerEl)
			.setName('Label zoom threshold')
			.setDesc('Minimum zoom level before note labels fade into view.')
			.addSlider((slider) =>
				slider
					.setLimits(0.15, 1.5, 0.05)
					.setValue(this.host.settings.labelFadeZoom)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ labelFadeZoom: val });
					}),
			);

		new Setting(containerEl)
			.setName('Always show active note label')
			.setDesc('Keep the currently open note labeled at any zoom level.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.alwaysShowActiveLabel).onChange(async (val) => {
					await this.host.updateSettings({ alwaysShowActiveLabel: val });
				}),
			);

		new Setting(containerEl)
			.setName('Hub telemetry rings')
			.setDesc('Display rotating segmented orbital arcs around highly connected notes.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.showHubRings).onChange(async (val) => {
					await this.host.updateSettings({ showHubRings: val });
				}),
			);

		new Setting(containerEl)
			.setName('Two-hop hover focus')
			.setDesc('Keep second-degree neighbors softly illuminated when hovering a node.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.twoHopHover).onChange(async (val) => {
					await this.host.updateSettings({ twoHopHover: val });
				}),
			);

		new Setting(containerEl)
			.setName('Custom node shapes')
			.setDesc('Style hub notes as hexagons and daily or journal notes as double rings.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.customNodeShapes).onChange(async (val) => {
					await this.host.updateSettings({ customNodeShapes: val });
				}),
			);

		new Setting(containerEl)
			.setName('Avoid label overlap')
			.setDesc('Automatically hide lower-priority labels that collide on screen.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.avoidLabelOverlap).onChange(async (val) => {
					await this.host.updateSettings({ avoidLabelOverlap: val });
				}),
			);

		new Setting(containerEl)
			.setName('Show orphan notes')
			.setDesc('Include notes that currently have no incoming or outgoing links.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.showOrphans).onChange(async (val) => {
					await this.host.updateSettings({ showOrphans: val });
				}),
			);

		new Setting(containerEl)
			.setName('Show unresolved links')
			.setDesc('Render uncreated linked notes as translucent ghost nodes.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.showUnresolved).onChange(async (val) => {
					await this.host.updateSettings({ showUnresolved: val });
				}),
			);

		new Setting(containerEl)
			.setName('Show tag hub nodes')
			.setDesc('Add dedicated diamond nodes for every #tag in your vault.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.showTagNodes).onChange(async (val) => {
					await this.host.updateSettings({ showTagNodes: val });
				}),
			);

		// Links & Animated Arrows
		new Setting(containerEl).setName('Links and animated arrows').setHeading();

		new Setting(containerEl)
			.setName('Directional arrows')
			.setDesc('Show sleek arrowheads pointing from source note to linked target.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.showArrows).onChange(async (val) => {
					await this.host.updateSettings({ showArrows: val });
				}),
			);

		new Setting(containerEl)
			.setName('Arrow size')
			.setDesc('Scale directional arrowheads.')
			.addSlider((slider) =>
				slider
					.setLimits(0.5, 2.0, 0.1)
					.setValue(this.host.settings.arrowSize)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ arrowSize: val });
					}),
			);

		new Setting(containerEl)
			.setName('Animated energy pulses')
			.setDesc('Stream luminous light packets along links in the link direction.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.animatePulses).onChange(async (val) => {
					await this.host.updateSettings({ animatePulses: val });
				}),
			);

		new Setting(containerEl)
			.setName('Adaptive pulses by link count')
			.setDesc('Automatically increase pulse speed and number of pulses as connected links increase.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.adaptivePulseSpeed).onChange(async (val) => {
					await this.host.updateSettings({ adaptivePulseSpeed: val });
				}),
			);

		new Setting(containerEl)
			.setName('Suggest unlinked mentions')
			.setDesc('Display faint clickable bridges where a note mentions another note title without linking it.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.showUnlinkedMentions).onChange(async (val) => {
					await this.host.updateSettings({ showUnlinkedMentions: val });
				}),
			);

		new Setting(containerEl)
			.setName('Pulse speed')
			.setDesc('Velocity of animated energy packets along links.')
			.addSlider((slider) =>
				slider
					.setLimits(0.2, 2.5, 0.1)
					.setValue(this.host.settings.pulseSpeed)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ pulseSpeed: val });
					}),
			);

		new Setting(containerEl)
			.setName('Pulses per link')
			.setDesc('Number of concurrent light packets flowing along each edge.')
			.addSlider((slider) =>
				slider
					.setLimits(1, 3, 1)
					.setValue(this.host.settings.pulseDensity)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ pulseDensity: val });
					}),
			);

		new Setting(containerEl)
			.setName('Curved link arcs')
			.setDesc('Use subtle organic curves and separate bidirectional links.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.curvedLinks).onChange(async (val) => {
					await this.host.updateSettings({ curvedLinks: val });
				}),
			);

		new Setting(containerEl)
			.setName('Link opacity')
			.setDesc('Base transparency of resting links.')
			.addSlider((slider) =>
				slider
					.setLimits(0.08, 0.8, 0.02)
					.setValue(this.host.settings.linkOpacity)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ linkOpacity: val });
					}),
			);

		// Tag Clusters & Color Groups
		new Setting(containerEl).setName('Tag clusters and color groups').setHeading();

		new Setting(containerEl)
			.setName('Cluster notes by tags')
			.setDesc('Color tagged notes harmonically and attract shared tags together.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.clusterByTags).onChange(async (val) => {
					await this.host.updateSettings({ clusterByTags: val });
				}),
			);

		new Setting(containerEl)
			.setName('Cluster cohesion strength')
			.setDesc('How strongly notes with the same tag gravitate into a constellation.')
			.addSlider((slider) =>
				slider
					.setLimits(0, 1.2, 0.05)
					.setValue(this.host.settings.clusterStrength)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ clusterStrength: val });
					}),
			);

		new Setting(containerEl)
			.setName('Show cluster nebulae')
			.setDesc('Render soft glowing aura clouds around multi-note tag clusters.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.showClusterNebulae).onChange(async (val) => {
					await this.host.updateSettings({ showClusterNebulae: val });
				}),
			);

		new Setting(containerEl)
			.setName('Show cluster tag labels')
			.setDesc('Display floating #tag headers above tag cluster nebulae.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.showClusterLabels).onChange(async (val) => {
					await this.host.updateSettings({ showClusterLabels: val });
				}),
			);

		new Setting(containerEl)
			.setName('Custom color rules')
			.setDesc('Assign specific glow colors to #tags, path:folders, or note keywords.')
			.addButton((btn) =>
				btn
					.setButtonText('Add rule')
					.setCta()
					.onClick(async () => {
						const nextRule: ColorGroupRule = {
							id: `${Date.now()}`,
							query: '#tag',
							color: this.host.settings.customAccentColor,
							enabled: true,
						};
						await this.host.updateSettings({
							colorGroups: [...this.host.settings.colorGroups, nextRule],
						});
						this.display();
					}),
			);

		const rulesContainer = containerEl.createDiv({ cls: 'ag-rules-list' });
		this.host.settings.colorGroups.forEach((rule, index) => {
			new Setting(rulesContainer)
				.setName(`Rule ${index + 1}`)
				.addToggle((toggle) =>
					toggle.setValue(rule.enabled).onChange(async (val) => {
						const updated = this.host.settings.colorGroups.map((r) =>
							r.id === rule.id ? { ...r, enabled: val } : r,
						);
						await this.host.updateSettings({ colorGroups: updated });
					}),
				)
				.addText((text) =>
					text
						.setPlaceholder('Example: #tag or path:folder')
						.setValue(rule.query)
						.onChange(async (val) => {
							const updated = this.host.settings.colorGroups.map((r) =>
								r.id === rule.id ? { ...r, query: val } : r,
							);
							await this.host.updateSettings({ colorGroups: updated });
						}),
				)
				.addColorPicker((picker) =>
					picker.setValue(rule.color).onChange(async (val) => {
						const updated = this.host.settings.colorGroups.map((r) =>
							r.id === rule.id ? { ...r, color: val } : r,
						);
						await this.host.updateSettings({ colorGroups: updated });
					}),
				)
				.addExtraButton((btn) =>
					btn
						.setIcon('trash')
						.setTooltip('Delete rule')
						.onClick(async () => {
							const updated = this.host.settings.colorGroups.filter(
								(r) => r.id !== rule.id,
							);
							await this.host.updateSettings({ colorGroups: updated });
							this.display();
						}),
				);
		});

		// 3D & Camera
		new Setting(containerEl).setName('Orbital 3d view and camera').setHeading();

		new Setting(containerEl)
			.setName('Default graph dimension')
			.setDesc('Start newly opened graph views in planar or orbital perspective mode.')
			.addDropdown((drop) =>
				drop
					.addOption('2d', 'Planar (2d)')
					.addOption('3d', 'Orbital (3d)')
					.setValue(this.host.settings.defaultDimension)
					.onChange(async (val) => {
						await this.host.updateSettings({ defaultDimension: val as GraphDimension });
					}),
			);

		new Setting(containerEl)
			.setName('Perspective field of view')
			.setDesc('Higher values create flatter orthographic depth; lower values increase spatial drama.')
			.addSlider((slider) =>
				slider
					.setLimits(360, 1200, 20)
					.setValue(this.host.settings.fov3d)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ fov3d: val });
					}),
			);

		new Setting(containerEl)
			.setName('Atmospheric depth fog')
			.setDesc('Dim distant nodes in orbital space to emphasize foreground depth.')
			.addSlider((slider) =>
				slider
					.setLimits(0, 1, 0.05)
					.setValue(this.host.settings.depthFog3d)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ depthFog3d: val });
					}),
			);

		new Setting(containerEl)
			.setName('Auto-orbit when idle')
			.setDesc('Gently rotate the orbital graph when idle.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.autoOrbit3d).onChange(async (val) => {
					await this.host.updateSettings({ autoOrbit3d: val });
				}),
			);

		new Setting(containerEl)
			.setName('Auto-orbit speed')
			.setDesc('Rotation speed when orbital auto-orbit is active.')
			.addSlider((slider) =>
				slider
					.setLimits(0.05, 1.2, 0.05)
					.setValue(this.host.settings.autoOrbitSpeed)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ autoOrbitSpeed: val });
					}),
			);

		// Physics & Interaction
		new Setting(containerEl).setName('Physics and interaction').setHeading();

		new Setting(containerEl)
			.setName('Repulsion force')
			.setDesc('How strongly nodes push apart to create breathing room.')
			.addSlider((slider) =>
				slider
					.setLimits(80, 600, 10)
					.setValue(this.host.settings.repulsionForce)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ repulsionForce: val });
					}),
			);

		new Setting(containerEl)
			.setName('Target link distance')
			.setDesc('Resting spring length between connected notes.')
			.addSlider((slider) =>
				slider
					.setLimits(50, 220, 5)
					.setValue(this.host.settings.linkDistance)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ linkDistance: val });
					}),
			);

		new Setting(containerEl)
			.setName('Center gravity')
			.setDesc('Pull unconnected clusters gently toward the center.')
			.addSlider((slider) =>
				slider
					.setLimits(0.01, 0.15, 0.005)
					.setValue(this.host.settings.centerGravity)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ centerGravity: val });
					}),
			);

		new Setting(containerEl)
			.setName('Default local graph depth')
			.setDesc('Number of link hops shown when opening a local graph.')
			.addSlider((slider) =>
				slider
					.setLimits(1, 3, 1)
					.setValue(this.host.settings.defaultLocalDepth)
					.setDynamicTooltip()
					.onChange(async (val) => {
						await this.host.updateSettings({ defaultLocalDepth: val });
					}),
			);

		new Setting(containerEl)
			.setName('Follow active note in local graph')
			.setDesc('Automatically re-center local graph views when switching notes.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.followActiveNote).onChange(async (val) => {
					await this.host.updateSettings({ followActiveNote: val });
				}),
			);

		new Setting(containerEl)
			.setName('Content preview card on hover')
			.setDesc('Show headings and subheadings inside the hover card after hovering on a node for 1.5 seconds.')
			.addToggle((toggle) =>
				toggle.setValue(this.host.settings.enableHoverPreview).onChange(async (val) => {
					await this.host.updateSettings({ enableHoverPreview: val });
				}),
			);

		new Setting(containerEl)
			.setName('Reset settings')
			.setDesc(
				`Restore all visual, cluster, 3D, and physics options to defaults (${DEFAULT_SETTINGS.theme}).`,
			)
			.addButton((btn) =>
				btn
					.setButtonText('Reset to defaults')
					.setWarning()
					.onClick(async () => {
						await this.host.resetSettings();
						this.display();
					}),
			);
	}
}
