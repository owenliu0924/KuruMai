import { getFlag, type Editor, type NoteId, type Tool } from '../../editor/editor';
import { t } from '../i18n';
import type { MarkItem } from './MarkingMenu';

type Flag = 'break' | 'ex' | 'firework' | 'star';

/**
 * Ring-menu choices for a note that was long-pressed. When that note is part of a larger selection,
 * the choices apply to the whole selection, as in a desktop context menu.
 */
export function noteMenu(editor: Editor, id: NoteId): MarkItem[] {
  const ids = editor.selection.has(id) && editor.selection.size > 1 ? [...editor.selection] : [id];
  if (!editor.selection.has(id)) editor.select([id]);
  const notes = ids.map((x) => editor.note(x)).filter(Boolean);
  const all = (f: Flag) => notes.length > 0 && notes.every((n) => getFlag(n!, f));
  const flagItem = (f: Flag, icon: string): MarkItem => ({ id: f, icon, label: t(f), on: all(f), run: () => editor.toggleFlag(f, ids) });
  const starable = notes.some((n) => n!.kind === 'tap');
  return [
    flagItem('break', 'break'),
    flagItem('ex', 'ex'),
    { id: 'mirror', icon: 'mirror', label: t('mirrorLR'), run: () => editor.mirror('lr', ids) },
    { id: 'rotate', icon: 'rotate', label: t('rotate'), run: () => editor.rotate(1, ids) },
    { id: 'delete', icon: 'trash', label: t('delete'), danger: true, run: () => editor.remove(ids) },
    { id: 'copy', icon: 'copy', label: t('copy'), run: () => void editor.copy(ids) },
    { id: 'star', icon: 'star', label: t('star'), on: all('star'), disabled: !starable, run: () => editor.toggleFlag('star', ids) },
    flagItem('firework', 'firework'),
  ];
}

/** Ring-menu choices for switching the placing tool, plus paste and seek. */
export function toolMenu(editor: Editor, setTool: (tl: Tool) => void, extra: { paste?: () => void; seek?: () => void } = {}): MarkItem[] {
  const tool = (id: Tool, icon: string): MarkItem => ({ id, icon, label: t(id), on: editor.tool === id, run: () => setTool(id) });
  return [
    tool('tap', 'tap'),
    tool('hold', 'hold'),
    tool('slide', 'slide'),
    tool('touch', 'touch'),
    tool('touchHold', 'touchhold'),
    { id: 'seek', icon: 'right', label: t('seekHere'), disabled: !extra.seek, run: () => extra.seek?.() },
    tool('select', 'cursor'),
    { id: 'paste', icon: 'paste', label: t('paste'), disabled: !extra.paste || !editor.clipboard.length, run: () => extra.paste?.() },
  ];
}

/** Flags for newly placed notes, toggled from the ring menu on an empty spot. */
export function placeFlagItems(editor: Editor): MarkItem[] {
  return (['break', 'ex'] as const).map((f) => ({
    id: 'flag-' + f,
    icon: f,
    label: t(f),
    on: editor.flags[f],
    run: () => {
      editor.flags = { ...editor.flags, [f]: !editor.flags[f] };
      editor.dispatchEvent(new Event('select'));
    },
  }));
}
