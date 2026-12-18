# KuruMai

Embeddable **maimai DX** chart (`simai` / `maidata.txt`) player, simulator, and editor as a single Web Component: `<kuru-mai>` (alias `<mai-chart>`).

Runs on WebGPU → WebGL2 → Canvas 2D inside Shadow DOM, with manual gameplay & DX scoring, an osu!lazer-style timeline & timing workbench, 120 fps video export, optional frosted glass UI, and offline PWA storage.

## Quick Start

```sh
npm install
npm run dev        # http://localhost:5173 → studio; /examples/*.html → embeds
npm test           # Vitest unit & smoke tests
npm run build      # dist/site → standalone PWA
npm run build:lib  # dist/lib  → embeddable mai-chart.js + chunks + assets
```

## Embed

Copy `dist/lib/` to your site:

```html
<script type="module" src="/kurumai/mai-chart.js"></script>

<!-- Player only -->
<kuru-mai mode="player" src="/charts/my-song/"></kuru-mai>

<!-- Standalone playable game + collapsible library (no editor) -->
<kuru-mai mode="player" play-mode="play" library="open" glass style="position: fixed; inset: 0; --mc-height: 100%"></kuru-mai>

<!-- Editor -->
<kuru-mai mode="editor" src="/charts/my-song.zip" style="--mc-height: 760px"></kuru-mai>

<!-- Full Studio -->
<kuru-mai mode="studio" style="position: fixed; inset: 0; --mc-height: 100%"></kuru-mai>
```

Or embed the standalone build via `<iframe>`: `index.html?mode=player&library=open&glass=1&src=/charts/my-song/`.

## Attributes

| Attribute | Values | Notes |
| --- | --- | --- |
| `mode` | `player` (default), `editor`, `studio` | Component mode |
| `src` | URL | Folder, `maidata.txt`, `.zip`, or `.adx` |
| `difficulty` | `1`–`7` | Defaults to Master, else hardest |
| `controls` | `auto` (default), `always`, `none` | Transport visibility |
| `controls-style` | `docked` (default), `overlay` | Rounded bar below ring, or floating overlay (fullscreen auto-hides) |
| `controls-layout` | `center` (default), `compact` | Centered Play/Pause bar or single compact row |
| `ui-style` / `glass` | `solid` (default), `glass` | Matte dark or frosted glass over rotating blurred cover art |
| `play-mode` | `auto` (default), `play` | Autoplay or interactive manual play with DX scoring |
| `playable` | `on` (default), `off` | Toggle Auto/Play switch in player |
| `library` | `open`, `closed` | Collapsible chart library (`Ctrl+B` toggles) |
| `view` | `edit` (default), `play` | Studio initial view |
| `timeline` | `vertical`, `horizontal` | Desktop defaults to vertical (`8 7 6 5 4 3 2 1 T`) |
| `difficulty-picker` | `dropdown` (default), `tabs` | Dropdown pill or inline tabs |
| `speed`, `touch-speed` | number | Approach speed (default `7.5`) |
| `skin` | `default` (DX), `deluxe` | Note sprite skin |
| `middle` | `combo` (default), `score`, `score-down`, `none` | Center ring display |
| `lang` | `zh-TW`, `en`, `ja` | Defaults to browser language |
| `assets` | URL | Base path for `skin/`, `sfx/`, `fonts/` |
| `touch-area`, `readonly`, `autoplay`, `nodrop`, `video`, `tour="off"` | flags | Optional behaviors |

## JavaScript API

```js
const km = document.querySelector('kuru-mai');

await km.load({ maidata, audio, background, video, difficulty });
await km.loadZip(fileOrUrl);
await km.loadFiles(fileList);
km.getMaidata(); km.setMaidata(text);
km.chart = '(150){4}1,2,3,4,E';

await km.play(); km.pause(); km.stop();
km.currentTime = 42.5;
km.playbackRate = 0.75;
km.difficulty = 5;
km.volume = 0.8; km.sfxVolume = 0.6;
km.settings = { tapSpeed: 8, answer: true, bgDim: 0.7 };
km.setLoop(30, 45);

const zip = await km.exportZip();
const png = await km.captureFrame({ time: 30, size: 1080 });
const mp4 = await km.recordVideo({ from: 0, to: 60, size: 1080, fps: 120, onProgress, signal });
```

**Events**: `ready`, `load`, `play`, `pause`, `ended`, `seek`, `timeupdate`, `change`, `judge`, `results`, `layoutchange`, `error`.

**Plugins & Headless**: Register plugins with `km.use(plugin)` / `MaiChartElement.use(plugin)`, or import `{ createPlayer, parseChart, serializeChart, Editor }` from `mai-chart.js` (see [examples/api.html](examples/api.html)).

## Shortcuts

- **Player**: `Space`/`K` play/pause · `←`/`→` ±5 s (`Shift` ±1 s) · `,`/`.` ±1 frame · `0`–`9` 0–90% · `F` fullscreen · `W E D C X Z A Q` + `S` manual play
- **Editor**: `Wheel` smooth grid scroll (fast spin accelerates) · `Shift+Wheel` 4× scroll · `Ctrl+Wheel` beat snap (`1/4`–`1/64`) · `Alt+Wheel` zoom · `Q W E R T Y` tools · `1`–`8` place · `B X F` `` ` `` Break/EX/Firework/Star · `P` test play · `Ctrl+B` library · `Ctrl+Z/Y/C/X/V/D/A` edit

## License & Disclaimer

- **Code**: **GPL-3.0-only** — ports note/slide/timing logic from [MajdataPlay](https://github.com/LingFeng-bbben/MajdataPlay) / MajdataView (see [docs/CREDITS.md](docs/CREDITS.md)).
- **Game Assets**: Sprites and SFX under `public/skin/`, `public/skin-deluxe/`, and `public/sfx/` are derived from the game and are **not** GPL; for local/personal use only.
- **Disclaimer**: KuruMai is an unofficial, non-commercial fan tool and is **not affiliated with, endorsed by, or sponsored by SEGA Corporation**. `maimai` and `maimai DX` are registered trademarks of SEGA Corporation.
