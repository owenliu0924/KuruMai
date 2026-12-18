import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { DIFFICULTY_COLORS, DIFFICULTY_NAMES } from '../../core/model';
import { getField, parseMaidata, serializeMaidata, setField } from '../../core/maidata';
import type { ElementContext } from '../../element/mai-chart';
import { readFileList, readZip, writeZip, type ChartFiles } from '../../io/files';
import { deleteChart, entryToFiles, filesToEntry, getChart, listCharts, newId, persist, putChart, type LibrarySummary } from '../../library/db';
import { IconButton, Dialog, Popover } from '../components';
import { download, fileSafe, pickFiles } from '../download';
import { lang, setLang, t, type Lang } from '../i18n';
import { Icon } from '../icons';
import { readPref, writePref } from '../prefs';
import { PlayerMode } from '../PlayerUI';
import { applyServiceWorkerUpdate, checkServiceWorkerUpdate, initServiceWorkerSync, swUpdateReady } from '../swClient';
import { StorageDialog } from './StorageDialog';
import { EditorApp } from '../editor/EditorApp';

const LAST = 'maicanvas:last';

/** Full-page app: chart library on the left, editor (or player) on the right. */
export function Studio({ ctx, playerOnly = false }: { ctx: ElementContext; playerOnly?: boolean }) {
  const { store, host } = ctx;
  const p = store.player;
  const [items, setItems] = useState<LibrarySummary[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [libView, setLibView] = useState<'list' | 'grid'>(() => {
    const a = host.getAttribute('library-view');
    if (a === 'grid' || a === 'list') return a;
    return readPref('lib-view') === 'grid' ? 'grid' : 'list';
  });
  const toggleLibView = (v: 'list' | 'grid') => {
    setLibView(v);
    writePref('lib-view', v);
  };
  const [view, setView] = useState<'edit' | 'play'>(() => (playerOnly || host.getAttribute('view') === 'play' ? 'play' : 'edit'));
  const [narrow, setNarrow] = useState(false);
  const [libOpen, setLibOpen] = useState(false);
  const [libW, setLibW] = useState(() => {
    const v = Number(readPref('libw'));
    return Number.isFinite(v) && v >= 200 ? Math.min(460, v) : 260;
  });
  const startLibSplit = (e: PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    el.classList.add('drag');
    const x0 = e.clientX;
    const w0 = libW;
    const move = (ev: PointerEvent) => setLibW(Math.max(200, Math.min(460, w0 + (ev.clientX - x0))));
    const up = () => {
      el.classList.remove('drag');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      setLibW((w) => (writePref('libw', String(w)), w));
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  // desktop sidebar: open, or folded into a thin rail (the `library` attribute or the last choice decides)
  const [docked, setDocked] = useState(() => {
    const a = host.getAttribute('library');
    if (a === 'open' || a === 'closed') return a === 'open';
    return readPref('library') !== 'closed';
  });
  const dock = (v: boolean) => {
    setDocked(v);
    writePref('library', v ? 'open' : 'closed');
  };
  const searchRef = useRef<HTMLInputElement>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [editItem, setEditItem] = useState<LibrarySummary | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; item: LibrarySummary } | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const pendingId = useRef<string | null>(null);
  const currentRef = useRef(current);
  currentRef.current = current;
  const thumbCache = useRef<{ src?: Blob; thumb?: Blob }>({});

  const refresh = async () => setItems(await listCharts().catch(() => []));

  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 1000));
    ro.observe(root.current!);
    return () => ro.disconnect();
  }, []);

  // first open: last chart, else the demo
  useEffect(() => {
    initServiceWorkerSync();
    void (async () => {
      void persist();
      await refresh();
      if (host.getAttribute('src') || p.chart) return;
      const last = localStorage.getItem(LAST);
      const list = await listCharts().catch(() => []);
      const id = list.find((x) => x.id === last)?.id ?? list[0]?.id;
      if (id) await open(id);
      else host.setAttribute('src', new URL('demo/', p.assetsBase + (p.assetsBase.endsWith('/') ? '' : '/')).href);
    })();
  }, []);

  const saveFailed = useRef(false);
  const save = (id: string) =>
    saveNow(id).catch((e) => {
      if (saveFailed.current) return;
      saveFailed.current = true;
      store.notify(`${t('error')}: ${String((e as Error)?.message ?? e)}`, true);
    });
  const saveNow = async (id: string) => {
    let files: ChartFiles | null = ctx.files.value;
    if (!files) {
      const existing = await getChart(id).catch(() => undefined);
      files = existing ? entryToFiles(existing) : { maidata: '', extra: new Map() };
    }
    const d = p.data;
    let thumb = thumbCache.current.thumb;
    if (files.background && files.background !== thumbCache.current.src) {
      thumb = await makeThumb(files.background).catch(() => undefined);
      thumbCache.current = { src: files.background, thumb };
    } else if (!files.background) {
      thumb = undefined;
    }
    const levels = d.difficulties.map((x) => `${DIFFICULTY_NAMES[x.index]}${x.level ? ' ' + x.level : ''}`).join(' · ');
    await putChart(filesToEntry(id, files, { title: d.title, artist: d.artist, levels, maidata: p.getMaidata(), thumb }));
    localStorage.setItem(LAST, id);
    setSaved(Date.now());
    await refresh();
  };

  // every load gets a library entry; edits autosave
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onLoad = () => {
      const id = pendingId.current ?? newId();
      pendingId.current = null;
      thumbCache.current = {};
      currentRef.current = id;
      setCurrent(id);
      void save(id);
    };
    const onChange = (e: Event) => {
      const what = (e as CustomEvent).detail?.what;
      if (what === 'settings' || !currentRef.current) return;
      clearTimeout(timer);
      const id = currentRef.current;
      timer = setTimeout(() => void save(id), 1200);
    };
    p.addEventListener('load', onLoad);
    p.addEventListener('change', onChange);
    return () => {
      clearTimeout(timer);
      p.removeEventListener('load', onLoad);
      p.removeEventListener('change', onChange);
    };
  }, []);

  const open = async (id: string) => {
    if (id === currentRef.current || openingId) return;
    setOpeningId(id);
    try {
      const e = await getChart(id);
      if (!e) return;
      pendingId.current = id;
      await ctx.openFiles(entryToFiles(e));
      localStorage.setItem(LAST, id);
      if (narrow) setLibOpen(false);
    } finally {
      setOpeningId(null);
    }
  };
  const remove = async (id: string) => {
    if (!confirm(t('confirmDelete'))) return;
    await deleteChart(id);
    if (id === currentRef.current) setCurrent(null);
    await refresh();
  };
  const renameChart = async (it: LibrarySummary) => {
    const next = prompt(t('rename'), it.title || t('untitled'));
    if (next === null || !next.trim()) return;
    const e = await getChart(it.id);
    if (!e) return;
    const md = serializeMaidata(setField(parseMaidata(e.maidata), 'title', next.trim()));
    await putChart({ ...e, title: next.trim(), maidata: md, updated: Date.now() });
    if (it.id === currentRef.current) p.setField('title', next.trim());
    await refresh();
  };
  const duplicateChart = async (it: LibrarySummary) => {
    const e = await getChart(it.id);
    if (!e) return;
    const copyTitle = `${it.title || t('untitled')} (Copy)`;
    const md = serializeMaidata(setField(parseMaidata(e.maidata), 'title', copyTitle));
    await putChart({ ...e, id: newId(), title: copyTitle, maidata: md, updated: Date.now() });
    await refresh();
    store.notify(`${t('duplicate')}: ${copyTitle}`);
  };
  const exportItemZip = async (it: LibrarySummary) => {
    const e = await getChart(it.id);
    if (!e) return;
    const bytes = await writeZip(entryToFiles(e), fileSafe(it.title || 'chart'));
    download(new Blob([bytes as BlobPart], { type: 'application/zip' }), fileSafe(it.title || 'chart') + '.zip');
  };
  const importFiles = async (folder: boolean) => {
    const files = await pickFiles(folder ? { folder: true } : { accept: '.zip,.adx,.txt,audio/*,image/*,video/*', multiple: true });
    if (!files.length) return;
    const zip = files.length === 1 && /\.(zip|adx)$/i.test(files[0].name);
    await ctx.openFiles(zip ? await readZip(files[0]) : await readFileList(files));
    if (narrow) setLibOpen(false);
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        if (narrow) setLibOpen((v) => !v);
        else dock(!docked);
      }
    };
    host.addEventListener('keydown', k);
    return () => host.removeEventListener('keydown', k);
  }, [narrow, docked]);

  const q = query.trim().toLowerCase();
  const shown = q ? items.filter((i) => (i.title + ' ' + i.artist).toLowerCase().includes(q)) : items;

  const swipeRef = useRef<{ x0: number; y0: number } | null>(null);
  const lib = (
    <aside
      class={'lib' + (narrow ? ' drawer' : '')}
      style={!narrow ? { width: libW + 'px' } : undefined}
      aria-label={t('library')}
      onPointerDown={narrow ? (e) => (swipeRef.current = { x0: e.clientX, y0: e.clientY }) : undefined}
      onPointerMove={
        narrow
          ? (e) => {
              const s = swipeRef.current;
              if (!s) return;
              const dx = s.x0 - e.clientX;
              if (dx > 52 && dx > Math.abs(e.clientY - s.y0) * 1.4) {
                swipeRef.current = null;
                setLibOpen(false);
              }
            }
          : undefined
      }
      onPointerUp={narrow ? () => (swipeRef.current = null) : undefined}
    >
      <div class="lib-head">
        <div class="brand">
          <span class="logo"><i /></span>
          <b class="grow">KuruMai</b>
          {narrow ? (
            <IconButton icon="x" label={t('close')} onClick={() => setLibOpen(false)} />
          ) : (
            <IconButton icon="sidebar" label={t('closeSidebar')} kbd="Ctrl+B" onClick={() => dock(false)} />
          )}
        </div>
        <label class="search">
          <Icon name="search" size={15} />
          <input ref={searchRef} placeholder={t('search')} value={query} aria-label={t('search')}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} />
        </label>
        <div class="lib-actions">
          <button class="lib-act primary" onClick={() => setNewOpen(true)}><Icon name="plus" size={15} /><span>{t('newChart')}</span></button>
          <button class="lib-act" onClick={() => importFiles(false)} title={t('openFiles')}><Icon name="file" size={15} /><span>{t('import')}</span></button>
          <button class="lib-act" onClick={() => importFiles(true)} title={t('openFolder')}><Icon name="folder" size={15} /></button>
        </div>
        <div class="nav-label row" style={{ justifyContent: 'space-between' }}>
          <span>{t('library')} <i class="lib-count mono">{shown.length}</i></span>
          <div class="view-sw" role="radiogroup" aria-label={t('view')}>
            <button role="radio" aria-checked={libView === 'list'} class={libView === 'list' ? 'on' : ''} title={t('library')} onClick={() => toggleLibView('list')}>
              <Icon name="list" size={14} />
            </button>
            <button role="radio" aria-checked={libView === 'grid'} class={libView === 'grid' ? 'on' : ''} title={t('view')} onClick={() => toggleLibView('grid')}>
              <Icon name="grid" size={14} />
            </button>
          </div>
        </div>
      </div>
      <div class={'lib-list' + (libView === 'grid' ? ' grid' : '')}>
        {!shown.length && <div class="empty">{t('empty')}</div>}
        {shown.map((it) => (
          <LibItem
            key={it.id}
            it={it}
            view={libView}
            on={it.id === current}
            busy={openingId === it.id}
            onOpen={() => open(it.id)}
            onMenu={(x, y) => setCtxMenu({ x, y, item: it })}
          />
        ))}
        {!q && (
          <button class="lib-drop-card" onClick={() => importFiles(false)}>
            <Icon name="upload" size={16} />
            <span>{t('noChart')}</span>
          </button>
        )}
      </div>
      <div class="lib-foot">
        <SavedAgo ts={saved} />
        {swUpdateReady.value && (
          <button class="stg-update-dot" title={t('updateAvailable')} onClick={applyServiceWorkerUpdate}>
            {t('reloadUpdate')}
          </button>
        )}
        <IconButton icon="storage" label={t('storageManager')} small onClick={() => setStorageOpen(true)} />
        <LangButton />
      </div>
    </aside>
  );

  return (
    <div class="studio" ref={root}>
      {narrow ? libOpen && lib : docked ? (
        <>
          {lib}
          <div class="splitter-v lib-split" onPointerDown={startLibSplit} role="separator" aria-orientation="vertical" />
        </>
      ) : (
        <nav class="lib-rail" aria-label={t('library')}>
          <IconButton icon="sidebar" label={t('openSidebar')} kbd="Ctrl+B" onClick={() => dock(true)} />
          <IconButton icon="plus" label={t('newChart')} onClick={() => setNewOpen(true)} />
          <IconButton icon="search" label={t('search')} onClick={() => (dock(true), setTimeout(() => searchRef.current?.focus(), 30))} />
          <IconButton icon="file" label={t('openFiles')} onClick={() => importFiles(false)} />
          <IconButton icon="folder" label={t('openFolder')} onClick={() => importFiles(true)} />
          <div style={{ flex: 1 }} />
          <IconButton icon="storage" label={t('storageManager')} onClick={() => setStorageOpen(true)} />
        </nav>
      )}
      {narrow && libOpen && <div class="sheet-scrim" style={{ zIndex: 34 }} onClick={() => setLibOpen(false)} />}
      <main>
        {view === 'edit' && !playerOnly ? (
          <EditorApp
            ctx={ctx}
            leading={
              <>
                {narrow && <IconButton icon="library" label={t('library')} onClick={() => setLibOpen(true)} />}
                <IconButton icon="eye" label={t('player')} onClick={() => setView('play')} />
              </>
            }
          />
        ) : (
          <div class="player-view">
            <PlayerMode store={store} controls="auto" controlsLayout={ctx.controlsLayout.value} controlsStyle={ctx.controlsStyle.value} onFullscreen={ctx.toggleFullscreen} playable={ctx.playable.value} />
            <div class="back-btn">
              {narrow && <IconButton icon="library" label={t('library')} cls="fill" onClick={() => setLibOpen(true)} />}
              {!playerOnly && (
                <button class="btn sm fill" onClick={() => (p.setPlayMode('auto'), setView('edit'))}>
                  <Icon name="edit" size={16} /> {t('editor')}
                </button>
              )}
            </div>
          </div>
        )}
      </main>
      {newOpen && <NewChartDialog onClose={() => setNewOpen(false)} onCreate={async (f) => { setNewOpen(false); await ctx.openFiles(f); }} />}
      {storageOpen && (
        <StorageDialog
          onClose={() => setStorageOpen(false)}
          onChanged={() => void refresh()}
          updateReady={swUpdateReady.value}
          onApplyUpdate={applyServiceWorkerUpdate}
          onCheckUpdate={checkServiceWorkerUpdate}
        />
      )}
      {editItem && (
        <EditChartDialog
          item={editItem}
          onClose={() => setEditItem(null)}
          onSaved={async (updatedId, files) => {
            setEditItem(null);
            await refresh();
            if (updatedId === currentRef.current) {
              pendingId.current = updatedId;
              await ctx.openFiles(files);
            }
          }}
        />
      )}
      {ctxMenu && (
        <LibContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          item={ctxMenu.item}
          playerOnly={playerOnly}
          onClose={() => setCtxMenu(null)}
          onOpen={() => { setCtxMenu(null); if (!playerOnly) setView('edit'); void open(ctxMenu.item.id); }}
          onPlay={() => { setCtxMenu(null); setView('play'); void open(ctxMenu.item.id); }}
          onEditInfo={() => { const it = ctxMenu.item; setCtxMenu(null); setEditItem(it); }}
          onRename={() => { const it = ctxMenu.item; setCtxMenu(null); void renameChart(it); }}
          onDuplicate={() => { const it = ctxMenu.item; setCtxMenu(null); void duplicateChart(it); }}
          onExport={() => { const it = ctxMenu.item; setCtxMenu(null); void exportItemZip(it); }}
          onDelete={() => { const id = ctxMenu.item.id; setCtxMenu(null); void remove(id); }}
        />
      )}
    </div>
  );
}

function SavedAgo({ ts }: { ts: number | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!ts) return;
    const id = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, [ts]);
  if (!ts) return <span class="muted sm grow" />;
  const mins = Math.floor((Date.now() - ts) / 60_000);
  const ago = mins < 1 ? '<1m ago' : mins < 60 ? `${mins}m ago` : `${Math.floor(mins / 60)}h ago`;
  return (
    <span class="muted sm grow mono" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
      {ago}
    </span>
  );
}

const LANGS: { id: Lang; short: string; label: string }[] = [
  { id: 'zh-TW', short: '繁中', label: '繁體中文' },
  { id: 'en', short: 'EN', label: 'English' },
  { id: 'ja', short: '日本語', label: '日本語' },
];

function LangButton() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const cur = LANGS.find((l) => l.id === lang.value) ?? LANGS[0];
  return (
    <>
      <button type="button" class="lang-btn" aria-label="Language" onClick={(e) => setAnchor(e.currentTarget)}>
        <span>{cur.short}</span>
        <Icon name="down" size={12} />
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} align="end" width={148}>
          {LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              class={'menu-item' + (l.id === lang.value ? ' on' : '')}
              onClick={() => {
                setLang(l.id);
                setAnchor(null);
              }}
            >
              <span class="grow">{l.label}</span>
              {l.id === lang.value && <Icon name="check" size={14} />}
            </button>
          ))}
        </Popover>
      )}
    </>
  );
}

/** Parse "Advanced 12 · Expert 13+ · Master 14+" into colored pills. */
function parseLevelBadges(levels: string): { color: string; name: string; lv: string }[] {
  if (!levels) return [];
  return levels
    .split(' · ')
    .map((part) => {
      const m = part.match(/^([A-Za-z:]+)\s*(.*)$/);
      const name = m?.[1] ?? part;
      const lv = m?.[2] ?? '';
      const idx = Object.entries(DIFFICULTY_NAMES).find(([, n]) => n.toLowerCase() === name.toLowerCase())?.[0];
      return { color: idx ? DIFFICULTY_COLORS[+idx] : '#8a8a8a', name, lv: lv || name[0] };
    })
    .filter((x) => x.lv);
}

function LibContextMenu({
  x,
  y,
  item,
  playerOnly,
  onClose,
  onOpen,
  onPlay,
  onEditInfo,
  onRename,
  onDuplicate,
  onExport,
  onDelete,
}: {
  x: number;
  y: number;
  item: LibrarySummary;
  playerOnly: boolean;
  onClose: () => void;
  onOpen: () => void;
  onPlay: () => void;
  onEditInfo: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth || 190;
    const h = el.offsetHeight || 220;
    setPos({
      left: Math.max(8, Math.min(innerWidth - w - 8, x)),
      top: Math.max(8, Math.min(innerHeight - h - 8, y)),
    });
  }, [x, y]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), onClose());
    addEventListener('keydown', k, true);
    return () => removeEventListener('keydown', k, true);
  }, [onClose]);
  return (
    <>
      <div class="scrim" onPointerDown={(e) => (e.stopPropagation(), onClose())} onContextMenu={(e) => (e.preventDefault(), onClose())} />
      <div ref={ref} class="pop ctx-menu" style={{ left: pos.left, top: pos.top, width: 196 }} role="menu" onPointerDown={(e) => e.stopPropagation()}>
        <div class="menu-label" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title || t('untitled')}</div>
        {!playerOnly && <button class="menu-item" onClick={onOpen}><Icon name="edit" size={15} /> {t('editor')}</button>}
        <button class="menu-item" onClick={onPlay}><Icon name="play" size={15} /> {t('play')}</button>
        <div class="menu-sep" />
        <button class="menu-item" onClick={onEditInfo}><Icon name="info" size={15} /> {t('metadata')}</button>
        <button class="menu-item" onClick={onRename}><Icon name="file" size={15} /> {t('rename')}</button>
        <button class="menu-item" onClick={onDuplicate}><Icon name="copy" size={15} /> {t('duplicate')}</button>
        <button class="menu-item" onClick={onExport}><Icon name="download" size={15} /> {t('exportZip')}</button>
        <div class="menu-sep" />
        <button class="menu-item danger" onClick={onDelete}><Icon name="trash" size={15} /> {t('delete')}</button>
      </div>
    </>
  );
}

function LibItem({
  it,
  view = 'list',
  on,
  busy,
  onOpen,
  onMenu,
}: {
  it: LibrarySummary;
  view?: 'list' | 'grid';
  on: boolean;
  busy?: boolean;
  onOpen: () => void;
  onMenu: (x: number, y: number) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!it.thumb) return;
    const u = URL.createObjectURL(it.thumb);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [it.thumb]);
  const badges = parseLevelBadges(it.levels);
  const onCtx = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onMenu(e.clientX, e.clientY);
  };
  if (view === 'grid') {
    return (
      <div
        class={'lib-card' + (on ? ' on' : '')}
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onContextMenu={onCtx}
        onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      >
        <div class="lib-card-art">
          {url ? <img src={url} alt="" /> : <div class="cover-ph"><Icon name="music" size={24} /></div>}
          {badges.length > 0 && (
            <div class="lib-card-dots">
              {badges.slice(-3).map((b, i) => (
                <span key={i} class="lib-lv-chip mono">
                  <i style={{ background: b.color }} />
                  {b.lv}
                </span>
              ))}
            </div>
          )}
          {busy ? (
            <span class="lib-card-act show"><span class="mini-spin" /></span>
          ) : (
            <button
              class="lib-card-act"
              aria-label={t('more')}
              onClick={(e) => {
                e.stopPropagation();
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                onMenu(r.left, r.bottom + 4);
              }}
            >
              <Icon name="more" size={14} />
            </button>
          )}
        </div>
        <div class="lib-card-info">
          <b>{it.title || t('untitled')}</b>
          <span>{it.artist || '—'}</span>
        </div>
      </div>
    );
  }
  return (
    <div
      class={'lib-item' + (on ? ' on' : '')}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onContextMenu={onCtx}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
    >
      {url ? <img src={url} alt="" /> : <div class="cover"><Icon name="music" size={18} /></div>}
      <div class="meta">
        <b>{it.title || t('untitled')}</b>
        <span>{it.artist || '—'}</span>
        {badges.length > 0 && (
          <div class="lib-row-badges">
            {badges.slice(-4).map((b, i) => (
              <span key={i} class="lib-lv-mini mono">
                <i style={{ background: b.color }} />
                {b.lv}
              </span>
            ))}
          </div>
        )}
      </div>
      {busy ? (
        <span class="mini-spin" />
      ) : (
        <button
          class="btn icon sm act"
          aria-label={t('more')}
          onClick={(e) => {
            e.stopPropagation();
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            onMenu(r.left, r.bottom + 4);
          }}
        >
          <Icon name="more" size={15} />
        </button>
      )}
    </div>
  );
}

const NEW_DIFFS = [2, 3, 4, 5, 6] as const;

function NewChartDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (f: import('../../io/files').ChartFiles) => void }) {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [designer, setDesigner] = useState('');
  const [diff, setDiff] = useState<number>(5);
  const [level, setLevel] = useState('13+');
  const [bpm, setBpm] = useState('120');
  const [first, setFirst] = useState('0');
  const [bars, setBars] = useState(8);
  const [audio, setAudio] = useState<File | null>(null);
  const [bg, setBg] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [bgUrl, setBgUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!bg) return setBgUrl(null);
    const u = URL.createObjectURL(bg);
    setBgUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [bg]);
  const create = () => {
    const b = parseFloat(bpm) > 0 ? parseFloat(bpm) : 120;
    const off = Number.isFinite(parseFloat(first)) ? parseFloat(first) : 0;
    const nBars = Math.max(1, Math.min(256, bars || 8));
    const body = Array.from({ length: nBars }, () => ',,,,').join('\n');
    const maidata = [
      `&title=${title || t('untitled')}`,
      `&artist=${artist}`,
      `&first=${off}`,
      `&des_${diff}=${designer}`,
      `&lv_${diff}=${level}`,
      `&inote_${diff}=(${b}){4}`,
      body,
      'E',
      '',
    ].join('\n');
    onCreate({ maidata, audio: audio ?? undefined, background: bg ?? undefined, video: video ?? undefined, extra: new Map() });
  };
  const pickBg = async () => setBg((await pickFiles({ accept: 'image/*' }))[0] ?? bg);
  const pickAudio = async () => setAudio((await pickFiles({ accept: 'audio/*,.mp3,.ogg,.wav,.m4a,.flac' }))[0] ?? audio);
  const pickVideo = async () => setVideo((await pickFiles({ accept: 'video/*' }))[0] ?? video);
  const mediaSlot = (icon: string, label: string, f: File | null, pick: () => void, clear: () => void) => (
    <div class="nc-media">
      <button type="button" class="nc-media-btn" onClick={pick}>
        <Icon name={icon} size={15} />
        <span class="nc-media-name">{f ? f.name : label}</span>
        {!f && <span class="muted sm">{t('choose')}</span>}
      </button>
      {f && (
        <button type="button" class="btn icon sm" aria-label={t('remove')} onClick={clear}>
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  );
  return (
    <Dialog title={t('newChart')} onClose={onClose}>
      <div class="nc-wrap">
        <div class="nc-preview">
          <button
            type="button"
            class="nc-jacket"
            onClick={() => void pickBg()}
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const f = [...(e.dataTransfer?.files ?? [])].find((x) => /^image\//i.test(x.type));
              if (f) setBg(f);
            }}
          >
            {bgUrl ? <img src={bgUrl} alt="" /> : (
              <div class="nc-jacket-ph">
                <Icon name="image" size={24} />
                <span>{t('bgFile')}</span>
              </div>
            )}
            <span class="nc-bpm mono">{parseFloat(bpm) > 0 ? parseFloat(bpm) : 120} BPM</span>
          </button>
          <div class="nc-card-info">
            <b>{title || t('untitled')}</b>
            <span>{artist || '—'}</span>
            <div class="nc-card-sub">
              <span>{DIFFICULTY_NAMES[diff]}</span>
              {level && <span class="mono">{level}</span>}
            </div>
          </div>
        </div>
        <div class="nc-fields">
          <div class="grid2">
            <label class="field"><span>{t('title')}</span>
              <input class="input" placeholder={t('untitled')} value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} /></label>
            <label class="field"><span>{t('artist')}</span>
              <input class="input" placeholder="—" value={artist} onInput={(e) => setArtist((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} /></label>
          </div>
          <div class="grid2">
            <label class="field"><span>{t('difficulty')}</span>
              <select class="input" value={diff} onChange={(e) => setDiff(+(e.target as HTMLSelectElement).value)}>
                {NEW_DIFFS.map((i) => <option key={i} value={i}>{DIFFICULTY_NAMES[i]}</option>)}
              </select>
            </label>
            <label class="field"><span>{t('level')}</span>
              <input class="input mono" placeholder="13+" value={level} onInput={(e) => setLevel((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} /></label>
          </div>
          <div class="grid3">
            <label class="field"><span>BPM</span>
              <input class="input mono" type="number" min="1" step="0.1" value={bpm} onInput={(e) => setBpm((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} /></label>
            <label class="field"><span>{t('first')}</span>
              <input class="input mono" type="number" step="0.01" value={first} onInput={(e) => setFirst((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} /></label>
            <label class="field"><span>{t('designer')}</span>
              <input class="input" placeholder="—" value={designer} onInput={(e) => setDesigner((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} /></label>
          </div>
          <div class="col" style={{ gap: '6px' }}>
            {mediaSlot('music', t('audioFile'), audio, () => void pickAudio(), () => setAudio(null))}
            {mediaSlot('film', t('videoFile'), video, () => void pickVideo(), () => setVideo(null))}
          </div>
          <div class="row" style={{ gap: '8px', justifyContent: 'space-between', marginTop: '4px' }}>
            <div class="row" style={{ gap: '2px' }}>
              {[4, 8, 16, 32].map((n) => (
                <button key={n} type="button" class={'chip sm' + (bars === n ? ' on' : '')} style={{ whiteSpace: 'nowrap' }} onClick={() => setBars(n)}>{n}b</button>
              ))}
            </div>
            <div class="row" style={{ gap: '8px', flex: 'none' }}>
              <button class="btn" onClick={onClose}>{t('cancel')}</button>
              <button class="btn primary" onClick={create}>{t('ok')}</button>
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

function EditChartDialog({
  item,
  onClose,
  onSaved,
}: {
  item: LibrarySummary;
  onClose: () => void;
  onSaved: (id: string, files: ChartFiles) => void | Promise<void>;
}) {
  const [title, setTitle] = useState(item.title || '');
  const [artist, setArtist] = useState(item.artist || '');
  const [first, setFirst] = useState('0');
  const [designer, setDesigner] = useState('');
  const [bg, setBg] = useState<Blob | null>(null);
  const [audio, setAudio] = useState<Blob | null>(null);
  const [video, setVideo] = useState<Blob | null>(null);
  const [bgUrl, setBgUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const entryRef = useRef<Awaited<ReturnType<typeof getChart>> | null>(null);

  useEffect(() => {
    void getChart(item.id).then((e) => {
      if (!e) return;
      entryRef.current = e;
      const d = parseMaidata(e.maidata);
      setTitle(d.title || '');
      setArtist(d.artist || '');
      setFirst(String(d.first || 0));
      setDesigner(getField(d.fields, 'des') ?? getField(d.fields, 'des_5') ?? '');
      const f = entryToFiles(e);
      setBg(f.background ?? null);
      setAudio(f.audio ?? null);
      setVideo(f.video ?? null);
      setLoaded(true);
    });
  }, [item.id]);

  useEffect(() => {
    if (!bg) return setBgUrl(null);
    const u = URL.createObjectURL(bg);
    setBgUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [bg]);

  const save = async () => {
    const e = entryRef.current;
    if (!e) return;
    let d = parseMaidata(e.maidata);
    d = setField(d, 'title', title || t('untitled'));
    d = setField(d, 'artist', artist);
    d = setField(d, 'first', String(Number.isFinite(parseFloat(first)) ? parseFloat(first) : 0));
    if (designer) d = setField(d, 'des', designer);
    const maidata = serializeMaidata(d);
    const prevFiles = entryToFiles(e);
    const files: ChartFiles = {
      ...prevFiles,
      maidata,
      background: bg ?? undefined,
      audio: audio ?? undefined,
      video: video ?? undefined,
    };
    const thumb = bg ? await makeThumb(bg).catch(() => e.thumb) : undefined;
    const levels = d.difficulties.map((x) => `${DIFFICULTY_NAMES[x.index]}${x.level ? ' ' + x.level : ''}`).join(' · ');
    await putChart(filesToEntry(e.id, files, { title: title || t('untitled'), artist, levels, maidata, thumb }));
    await onSaved(e.id, files);
  };

  return (
    <Dialog title={t('metadata')} onClose={onClose}>
      {!loaded ? (
        <div class="row" style={{ justifyContent: 'center', padding: '28px' }}><div class="spinner" /></div>
      ) : (
        <div class="nc-wrap">
          <div class="nc-preview">
            <button
              type="button"
              class="nc-jacket"
              onClick={async () => setBg((await pickFiles({ accept: 'image/*' }))[0] ?? bg)}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const f = [...(e.dataTransfer?.files ?? [])].find((x) => /^image\//i.test(x.type));
                if (f) setBg(f);
              }}
            >
              {bgUrl ? <img src={bgUrl} alt="" /> : (
                <div class="nc-jacket-ph">
                  <Icon name="image" size={24} />
                  <span>{t('bgFile')}</span>
                </div>
              )}
            </button>
            <div class="nc-card-info">
              <b>{title || t('untitled')}</b>
              <span>{artist || '—'}</span>
            </div>
          </div>
          <div class="nc-fields">
            <label class="field"><span>{t('title')}</span>
              <input class="input" value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} /></label>
            <label class="field"><span>{t('artist')}</span>
              <input class="input" value={artist} onInput={(e) => setArtist((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} /></label>
            <div class="grid2">
              <label class="field"><span>{t('designer')}</span>
                <input class="input" value={designer} onInput={(e) => setDesigner((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} /></label>
              <label class="field"><span>{t('first')}</span>
                <input class="input mono" type="number" step="0.001" value={first} onInput={(e) => setFirst((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.stopPropagation()} /></label>
            </div>
            <div class="col" style={{ gap: '6px' }}>
              <div class="nc-media">
                <button type="button" class="nc-media-btn" onClick={async () => setAudio((await pickFiles({ accept: 'audio/*,.mp3,.ogg,.wav,.m4a,.flac' }))[0] ?? audio)}>
                  <Icon name="music" size={15} />
                  <span class="nc-media-name">{audio instanceof File ? audio.name : audio ? t('mediaAudio') + ' ✓' : t('audioFile')}</span>
                  <span class="muted sm">{audio ? t('replace') : t('choose')}</span>
                </button>
              </div>
              <div class="nc-media">
                <button type="button" class="nc-media-btn" onClick={async () => setVideo((await pickFiles({ accept: 'video/*' }))[0] ?? video)}>
                  <Icon name="film" size={15} />
                  <span class="nc-media-name">{video instanceof File ? video.name : video ? t('mediaVideo') + ' ✓' : t('videoFile')}</span>
                  <span class="muted sm">{video ? t('replace') : t('choose')}</span>
                </button>
                {video && <button type="button" class="btn icon sm" aria-label={t('remove')} onClick={() => setVideo(null)}><Icon name="x" size={14} /></button>}
              </div>
            </div>
            <div class="row" style={{ gap: '8px', justifyContent: 'flex-end', marginTop: '6px' }}>
              <button class="btn" onClick={onClose}>{t('cancel')}</button>
              <button class="btn primary" onClick={() => void save()}>{t('save')}</button>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}

async function makeThumb(src: Blob): Promise<Blob | undefined> {
  const bmp = await createImageBitmap(src);
  const s = 96;
  const c = new OffscreenCanvas(s, s);
  const g = c.getContext('2d')!;
  const k = Math.max(s / bmp.width, s / bmp.height);
  g.drawImage(bmp, (s - bmp.width * k) / 2, (s - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
  bmp.close();
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
}

