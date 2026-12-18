/**
 * KuruMai: maimai DX chart player and editor for the web.
 *
 * Importing this module registers `<mai-chart>`. Everything else is exported
 * for programmatic use (headless player, editing model, simai tools).
 */
import { define, MaiChartElement, type Mode } from './element/mai-chart';

export { define, MaiChartElement, type Mode };
export { Player, createPlayer, DEFAULT_SETTINGS, type PlayerSettings, type Quality, type PlayerOptions, type LoadInput, type PlayerState } from './player/player';
export { Editor, type Tool, type NoteId } from './editor/editor';
export { parseChart } from './core/simai/parse';
export { serializeChart, noteText } from './core/simai/serialize';
export { parseMaidata, serializeMaidata, setField, emptyMaidata } from './core/maidata';
export { compileChart } from './core/compile';
export { readZip, readFileList, writeZip, type ChartFiles } from './io/files';
export type { Chart, MaiData, Note, NoteGroup } from './core/model';

define();
export type {
  KuruMaiPlugin,
  MaiCanvasPlugin,
  PluginAPI,
  ToolbarButton,
  SettingsSection,
  Shortcut,
  OverlayDraw,
} from './ext/plugins';
