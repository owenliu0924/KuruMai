import './index';
import { attachServiceWorker } from './ui/swClient';

// The standalone page doubles as an iframe embed: ?mode=player&src=...
const el = document.getElementById('app')!;
const q = new URLSearchParams(location.search);
for (const k of ['mode', 'src', 'difficulty', 'controls', 'controls-layout', 'controls-style', 'ui-style', 'speed', 'touch-speed', 'lang', 'play-mode', 'playable', 'library', 'view', 'timeline', 'difficulty-picker', 'skin', 'middle']) {
  const v = q.get(k);
  if (v) el.setAttribute(k, v);
}
if (q.has('glass')) el.setAttribute('glass', '');
if (q.has('autoplay')) el.setAttribute('autoplay', '');
if (q.has('readonly')) el.setAttribute('readonly', '');

// Offline cache for the standalone page only (never registered by the embeddable build).
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !import.meta.env.DEV) {
  addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => attachServiceWorker(reg))
      .catch(() => {});
  });
}
