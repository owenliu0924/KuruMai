/** Small per-browser preferences (localStorage, ignored where storage is blocked). */
export function readPref(k: string): string | null {
  try {
    return localStorage.getItem('maicanvas:' + k);
  } catch {
    return null;
  }
}

export function writePref(k: string, v: string) {
  try {
    localStorage.setItem('maicanvas:' + k, v);
  } catch {
    /* private mode */
  }
}
