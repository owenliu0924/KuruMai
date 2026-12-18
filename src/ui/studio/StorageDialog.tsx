import { useEffect, useState } from 'preact/hooks';
import { writeZip } from '../../io/files';
import {
  clearOfflineCache,
  deleteChart,
  entryToFiles,
  getChart,
  inspectStorage,
  persist,
  type ChartStorageItem,
  type StorageReport,
} from '../../library/db';
import { Dialog } from '../components';
import { t } from '../i18n';
import { Icon } from '../icons';
import { download, fileSafe } from '../download';

export const APP_VERSION = '0.1.0';

function fmtBytes(n: number): string {
  if (!n || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function StorageDialog({
  onClose,
  onChanged,
  updateReady,
  onApplyUpdate,
  onCheckUpdate,
}: {
  onClose: () => void;
  onChanged: () => void;
  updateReady?: boolean;
  onApplyUpdate?: () => void;
  onCheckUpdate?: () => Promise<'updated' | 'latest' | 'offline' | 'unsupported'>;
}) {
  const [report, setReport] = useState<StorageReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkMsg, setCheckMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<'charts' | 'cache'>('charts');

  const reload = async () => {
    setReport(await inspectStorage());
  };

  useEffect(() => {
    void reload();
  }, []);

  const enablePersist = async () => {
    setBusy(true);
    try {
      await persist();
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const removeChart = async (c: ChartStorageItem) => {
    if (!confirm(`${t('confirmDelete')}\n${c.title || t('untitled')} (${fmtBytes(c.totalBytes)})`)) return;
    await deleteChart(c.id);
    onChanged();
    await reload();
  };

  const exportChart = async (c: ChartStorageItem) => {
    const e = await getChart(c.id);
    if (!e) return;
    const bytes = await writeZip(entryToFiles(e), fileSafe(c.title || 'chart'));
    download(new Blob([bytes as BlobPart], { type: 'application/zip' }), fileSafe(c.title || 'chart') + '.zip');
  };

  const wipeCache = async () => {
    if (!confirm(t('confirmClearCache'))) return;
    setBusy(true);
    try {
      await clearOfflineCache();
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const checkUpdate = async () => {
    if (!onCheckUpdate) return;
    setBusy(true);
    setCheckMsg(null);
    try {
      const r = await onCheckUpdate();
      setCheckMsg(
        r === 'updated'
          ? t('updateAvailable')
          : r === 'offline'
            ? t('offline')
            : r === 'unsupported'
              ? t('swUnsupported')
              : t('upToDate'),
      );
    } finally {
      setBusy(false);
    }
  };

  const usedPct = report && report.quota > 0 ? Math.min(100, (report.usage / report.quota) * 100) : 0;
  const chartPct = report && report.usage > 0 ? Math.min(100, (report.chartsTotalBytes / Math.max(report.usage, report.chartsTotalBytes + report.cacheTotalBytes)) * 100) : 0;
  const cachePct = report && report.usage > 0 ? Math.min(100 - chartPct, (report.cacheTotalBytes / Math.max(report.usage, report.chartsTotalBytes + report.cacheTotalBytes)) * 100) : 0;

  return (
    <Dialog title={t('storageManager')} onClose={onClose}>
      {!report ? (
        <div class="row" style={{ justifyContent: 'center', padding: '32px' }}>
          <div class="spinner" />
        </div>
      ) : (
        <div class="stg-wrap">
          {/* Quota & persistence summary */}
          <div class="stg-summary">
            <div class="stg-head">
              <div>
                <div class="stg-big mono">{fmtBytes(report.usage)}</div>
                <div class="muted sm">
                  {report.quota > 0 ? `${t('storageQuota')} ${fmtBytes(report.quota)} (${usedPct.toFixed(1)}%)` : t('localStorage')}
                </div>
              </div>
              <div class="stg-badges">
                {report.persisted ? (
                  <span class="stg-pill ok">
                    <Icon name="check" size={13} /> {t('storagePersisted')}
                  </span>
                ) : (
                  <button type="button" class="btn sm" disabled={busy} onClick={() => void enablePersist()}>
                    {t('enablePersist')}
                  </button>
                )}
              </div>
            </div>
            <div class="stg-bar" aria-hidden="true">
              <div class="stg-seg charts" style={{ width: `${Math.max(report.chartsTotalBytes ? 2 : 0, chartPct)}%` }} />
              <div class="stg-seg cache" style={{ width: `${Math.max(report.cacheTotalBytes ? 2 : 0, cachePct)}%` }} />
            </div>
            <div class="stg-legend">
              <span><i class="dot charts" /> {t('chartFiles')} · <b class="mono">{fmtBytes(report.chartsTotalBytes)}</b></span>
              <span><i class="dot cache" /> {t('offlineFramework')} · <b class="mono">{fmtBytes(report.cacheTotalBytes)}</b></span>
            </div>
          </div>

          {/* Offline PWA & Version sync card */}
          <div class="stg-sync">
            <div class="stg-sync-info">
              <div class="row" style={{ gap: '8px' }}>
                <span class={'stg-dot ' + (navigator.onLine ? 'on' : 'off')} />
                <b>KuruMai v{APP_VERSION}</b>
                <span class="muted sm">{navigator.onLine ? t('onlineReady') : t('offlineMode')}</span>
              </div>
              {checkMsg && <div class="muted sm" style={{ marginTop: '2px' }}>{checkMsg}</div>}
            </div>
            <div class="row" style={{ gap: '6px' }}>
              {updateReady && onApplyUpdate ? (
                <button type="button" class="btn sm fill" onClick={onApplyUpdate}>
                  {t('reloadUpdate')}
                </button>
              ) : (
                <button type="button" class="btn sm" disabled={busy} onClick={() => void checkUpdate()}>
                  {t('checkUpdate')}
                </button>
              )}
            </div>
          </div>

          {/* Tabs: Charts vs Offline Cache */}
          <div class="tabs stg-tabs">
            <button type="button" class={tab === 'charts' ? 'on' : ''} onClick={() => setTab('charts')}>
              {t('chartFiles')} ({report.charts.length})
            </button>
            <button type="button" class={tab === 'cache' ? 'on' : ''} onClick={() => setTab('cache')}>
              {t('offlineFramework')} ({report.caches.reduce((s, b) => s + b.count, 0)})
            </button>
          </div>

          {tab === 'charts' ? (
            <div class="stg-list">
              {!report.charts.length ? (
                <div class="empty">{t('empty')}</div>
              ) : (
                report.charts.map((c) => (
                  <div key={c.id} class="stg-item">
                    <div class="stg-item-main">
                      <div class="stg-item-title">{c.title || t('untitled')}</div>
                      <div class="stg-chips">
                        <span class="stg-chip">{t('maidataFile')} {fmtBytes(c.maidataBytes)}</span>
                        {c.audioBytes > 0 && <span class="stg-chip">{t('audioFile')} {fmtBytes(c.audioBytes)}</span>}
                        {c.bgBytes > 0 && <span class="stg-chip">{t('bgFile')} {fmtBytes(c.bgBytes)}</span>}
                        {c.videoBytes > 0 && <span class="stg-chip">{t('videoFile')} {fmtBytes(c.videoBytes)}</span>}
                      </div>
                    </div>
                    <span class="stg-size mono">{fmtBytes(c.totalBytes)}</span>
                    <button type="button" class="btn icon sm" title={t('exportZip')} onClick={() => void exportChart(c)}>
                      <Icon name="download" size={14} />
                    </button>
                    <button type="button" class="btn icon sm" title={t('delete')} onClick={() => void removeChart(c)}>
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div class="stg-list">
              {!report.caches.length ? (
                <div class="empty">{t('noCacheYet')}</div>
              ) : (
                report.caches.map((b) => (
                  <div key={b.name} class="stg-item">
                    <div class="stg-item-main">
                      <div class="stg-item-title mono">{b.name}</div>
                      <div class="muted sm">{b.count} {t('cachedFiles')}</div>
                    </div>
                    <span class="stg-size mono">{fmtBytes(b.bytes)}</span>
                  </div>
                ))
              )}
              {report.caches.length > 0 && (
                <div class="row" style={{ justifyContent: 'flex-end', paddingTop: '6px' }}>
                  <button type="button" class="btn sm" disabled={busy} onClick={() => void wipeCache()}>
                    {t('clearOfflineCache')}
                  </button>
                </div>
              )}
            </div>
          )}

          <div class="dialog-foot">
            <button type="button" class="btn sm fill" onClick={onClose}>{t('close')}</button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
