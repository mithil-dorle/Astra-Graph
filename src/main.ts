/**
 * Lumen-Graph plugin entry point.
 * Keeps startup minimal by registering only the graph view, commands, ribbon icon,
 * hover-link source, and dedicated settings tab.
 */
import { Plugin, WorkspaceLeaf } from 'obsidian';
import { registerCommands } from './commands';
import {
	DEFAULT_SETTINGS,
	HOVER_LINK_SOURCE_ID,
	VIEW_TYPE_LUMEN_GRAPH,
} from './settings';
import { GraphScope, LumenGraphSettings } from './types';
import { FuturisticGraphView } from './ui/graphView';
import { LumenGraphSettingTab } from './ui/settingsTab';

interface AppWithSettings {
	setting?: {
		open: () => void;
		openTabById: (id: string) => void;
	};
}

/** Main Obsidian plugin class managing settings persistence and graph view lifecycle. */
export default class LumenGraphPlugin extends Plugin {
	settings: LumenGraphSettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		await this.loadSettings();

		this.registerView(
			VIEW_TYPE_LUMEN_GRAPH,
			(leaf: WorkspaceLeaf) => new FuturisticGraphView(leaf, this, 'global'),
		);

		this.registerHoverLinkSource(HOVER_LINK_SOURCE_ID, {
			display: 'Lumen-Graph',
			defaultMod: true,
		});

		this.addRibbonIcon('orbit', 'Open futuristic graph', () => {
			void this.openGraphView('global');
		});

		registerCommands(this);
		this.addSettingTab(new LumenGraphSettingTab(this.app, this));
	}

	onunload(): void {
		// Views and events registered via this.register* are cleaned up automatically.
	}

	/** Loads persisted settings merged with defaults. */
	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<LumenGraphSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded ?? {});
	}

	/** Persists the current settings object to plugin storage. */
	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	/** Applies a partial settings update, saves it, and refreshes all open graph panes. */
	async updateSettings(patch: Partial<LumenGraphSettings>): Promise<void> {
		this.settings = { ...this.settings, ...patch };
		await this.saveSettings();
		this.refreshOpenViews();
	}

	/** Restores all settings, custom rules, and saved presets back to defaults. */
	async resetSettings(): Promise<void> {
		this.settings = { ...DEFAULT_SETTINGS, colorGroups: [], viewPresets: [] };
		await this.saveSettings();
		this.refreshOpenViews();
	}

	/** Opens Obsidian's settings modal directly on this plugin's configuration tab. */
	openPluginSettings(): void {
		const appWithSetting = this.app as unknown as AppWithSettings;
		if (appWithSetting.setting) {
			appWithSetting.setting.open();
			appWithSetting.setting.openTabById(this.manifest.id);
		}
	}

	/** Opens or focuses a global tab or local sidebar graph view. */
	async openGraphView(scope: GraphScope): Promise<void> {
		const { workspace } = this.app;
		const existing = workspace.getLeavesOfType(VIEW_TYPE_LUMEN_GRAPH);

		let targetLeaf: WorkspaceLeaf | undefined;
		if (scope === 'local') {
			targetLeaf = workspace.getRightLeaf(false) ?? workspace.getLeaf('tab');
		} else {
			targetLeaf = existing[0] ?? workspace.getLeaf('tab');
		}

		if (!targetLeaf) return;

		await targetLeaf.setViewState({
			type: VIEW_TYPE_LUMEN_GRAPH,
			active: true,
			state: {
				scope,
				dimension: this.settings.defaultDimension,
				localDepth: this.settings.defaultLocalDepth,
				localAnchorPath: this.app.workspace.getActiveFile()?.path ?? null,
			},
		});

		await workspace.revealLeaf(targetLeaf);
	}

	private refreshOpenViews(): void {
		const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_LUMEN_GRAPH);
		for (const leaf of leaves) {
			if (leaf.view instanceof FuturisticGraphView) {
				leaf.view.onSettingsUpdated();
			}
		}
	}
}
