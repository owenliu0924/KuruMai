import { signal } from '@preact/signals';

/** True when a newer KuruMai Service Worker has finished installing and is waiting to activate. */
export const swUpdateReady = signal(false);

let regRef: ServiceWorkerRegistration | null = null;
let wired = false;

export function attachServiceWorker(reg: ServiceWorkerRegistration) {
  regRef = reg;
  if (reg.waiting) swUpdateReady.value = true;
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    if (!w) return;
    w.addEventListener('statechange', () => {
      if (w.state === 'installed' && navigator.serviceWorker.controller) {
        swUpdateReady.value = true;
      }
    });
  });
}

export function initServiceWorkerSync() {
  if (wired || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  wired = true;
  void navigator.serviceWorker.getRegistration().then((r) => r && attachServiceWorker(r));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) location.reload();
  });
  window.addEventListener('online', () => {
    void checkServiceWorkerUpdate();
  });
}

let reloading = false;

export async function checkServiceWorkerUpdate(): Promise<'updated' | 'latest' | 'offline' | 'unsupported'> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return 'unsupported';
  if (!navigator.onLine) return 'offline';
  try {
    const reg = regRef ?? (await navigator.serviceWorker.getRegistration());
    if (!reg) return 'unsupported';
    regRef = reg;
    await reg.update();
    if (reg.waiting || reg.installing) {
      attachServiceWorker(reg);
      if (reg.waiting) swUpdateReady.value = true;
      return 'updated';
    }
    return 'latest';
  } catch {
    return 'unsupported';
  }
}

export function applyServiceWorkerUpdate() {
  reloading = true;
  if (regRef?.waiting) {
    regRef.waiting.postMessage({ type: 'SKIP_WAITING' });
    setTimeout(() => location.reload(), 600);
  } else {
    location.reload();
  }
}
