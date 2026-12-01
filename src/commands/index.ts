/**
 * Command palette registrations for opening views, switching dimensions, and cycling themes.
 */
import { Notice, Plugin } from 'obsidian';
import { THEME_LIST } from '../graph/themes';
import { GraphScope, LumenGraphSettings } from '../types';
import { FuturisticGraphView } from '../ui/graphView';

export interface CommandHost extends Plugin {
	settings: LumenGraphSettings;
	openGraphView: (scope: GraphScope) => Promise<void>;
	updateSettings: (patch: Partial<LumenGraphSettings>) => Promise<void>;
}

/** Registers all user-facing Obsidian commands for the graph plugin. */
export function registerCommands(plugin: CommandHost): void {
	plugin.addCommand({
		id: 'open-global-graph',
		name: 'Open global graph',
		callback: () => {
			void plugin.openGraphView('global');
		},
	});

	plugin.addCommand({
		id: 'open-local-graph',
		name: 'Open local graph for current note',
		callback: () => {
			void plugin.openGraphView('local');
		},
	});

	plugin.addCommand({
		id: 'toggle-2d-3d',
		name: 'Toggle planar and orbital view',
		checkCallback: (checking: boolean) => {
			const view = plugin.app.workspace.getActiveViewOfType(FuturisticGraphView);
			if (view) {
				if (!checking) {
					view.toggleDimension();
				}
				return true;
			}
			return false;
		},
	});

	plugin.addCommand({
		id: 'cycle-color-theme',
		name: 'Cycle futuristic color theme',
		callback: () => {
			const idx = THEME_LIST.findIndex((t) => t.id === plugin.settings.theme);
			const next = THEME_LIST[(idx + 1) % THEME_LIST.length];
			if (next) {
				void plugin.updateSettings({ theme: next.id }).then(() => {
					new Notice(`Graph theme: ${next.name}`);
				});
			}
		},
	});
}
