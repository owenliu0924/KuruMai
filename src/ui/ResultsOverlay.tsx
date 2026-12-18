import { DIFFICULTY_NAMES } from '../core/model';
import type { PlayStats } from '../play/judge';
import { t } from './i18n';
import { Icon } from './icons';
import { DiffBadge } from './PlayerUI';
import type { Store } from './store';

const RANK_COLOR: Record<string, string> = {
  'SSS+': '#f6d365',
  SSS: '#f6d365',
  'SS+': '#f0b86e',
  SS: '#f0b86e',
  'S+': '#e8a87c',
  S: '#e8a87c',
  AAA: '#7cb5f9',
  AA: '#7cb5f9',
  A: '#7cb5f9',
};

const GRADE_ROWS: { key: keyof PlayStats['counts']; label: 'critical' | 'perfect' | 'great' | 'good' | 'miss'; color: string }[] = [
  { key: 'cPerfect', label: 'critical', color: '#f5b82e' },
  { key: 'perfect', label: 'perfect', color: '#f08a24' },
  { key: 'great', label: 'great', color: '#e0589c' },
  { key: 'good', label: 'good', color: '#64c85a' },
  { key: 'miss', label: 'miss', color: '#7a7a7a' },
];

const TYPE_ROWS: { key: keyof PlayStats['byType']; label: string }[] = [
  { key: 'tap', label: 'Tap' },
  { key: 'hold', label: 'Hold' },
  { key: 'slide', label: 'Slide' },
  { key: 'touch', label: 'Touch' },
  { key: 'break', label: 'Break' },
];

export function ResultsOverlay({
  store,
  stats,
  onRetry,
  onAuto,
  onClose,
}: {
  store: Store;
  stats: PlayStats;
  onRetry: () => void;
  onAuto: () => void;
  onClose: () => void;
}) {
  const p = store.player;
  const cur = store.difficulty.value;
  const diff = p.data.difficulties.find((d) => d.index === cur);
  const rankCol = RANK_COLOR[stats.rank] ?? 'var(--text-2)';
  return (
    <div class="res-scrim" role="dialog" aria-modal="true" aria-label={t('resultsTitle')} onPointerDown={(e) => e.stopPropagation()}>
      <div class="res-card">
        <div class="res-head">
          <div class="res-song">
            <DiffBadge index={cur} level={diff?.level} />
            <div class="res-song-meta">
              <b>{p.data.title || t('untitled')}</b>
              <span>{[p.data.artist, DIFFICULTY_NAMES[cur]].filter(Boolean).join(' · ')}</span>
            </div>
          </div>
          {stats.clearBadge && <span class={'res-badge ' + (stats.clearBadge.startsWith('AP') ? 'ap' : 'fc')}>{stats.clearBadge}</span>}
          <button class="btn icon sm" aria-label={t('close')} onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </div>

        <div class="res-hero">
          <div class="res-rank" style={{ color: rankCol }}>{stats.rank}</div>
          <div class="res-score-col">
            <div class="res-ach mono">{stats.achievement.toFixed(4)}<span>%</span></div>
            <div class="res-sub">
              <span>{t('maxCombo')} <b class="mono">{stats.maxCombo}</b><i class="muted">/{stats.total}</i></span>
              <span>{t('dxScore')} <b class="mono">{stats.dxScore}</b><i class="muted">/{stats.maxDxScore}</i></span>
              <span class="res-fl">
                <i class="fast">F {stats.fast}</i>
                <i class="late">L {stats.late}</i>
              </span>
            </div>
          </div>
        </div>

        <div class="res-grades">
          {GRADE_ROWS.map((g) => (
            <div key={g.key} class="res-grade">
              <span class="res-dot" style={{ background: g.color }} />
              <span class="res-gname">{t(g.label)}</span>
              <b class="mono">{stats.counts[g.key]}</b>
            </div>
          ))}
        </div>

        <div class="res-table-wrap">
          <table class="res-table">
            <thead>
              <tr>
                <th />
                <th>CP</th>
                <th>P</th>
                <th>Gr</th>
                <th>Gd</th>
                <th>M</th>
              </tr>
            </thead>
            <tbody>
              {TYPE_ROWS.map((r) => {
                const c = stats.byType[r.key];
                const sum = c.cPerfect + c.perfect + c.great + c.good + c.miss;
                return (
                  <tr key={r.key} class={sum === 0 ? 'dim' : ''}>
                    <td>{r.label}</td>
                    <td class="mono">{c.cPerfect}</td>
                    <td class="mono">{c.perfect}</td>
                    <td class="mono">{c.great}</td>
                    <td class="mono">{c.good}</td>
                    <td class="mono">{c.miss}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div class="res-actions">
          <button class="btn" onClick={onAuto}>{t('switchAuto')}</button>
          <span class="grow" />
          <button class="btn primary" onClick={onRetry}>
            <Icon name="rotate" size={16} /> {t('retryPlay')}
          </button>
        </div>
      </div>
    </div>
  );
}
