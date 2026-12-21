// The opening sequence on the cover: on by default, once per session, never with
// reduced motion. The owner can turn it off in Settings.
import { signal } from '@preact/signals';

const KEY_OFF = 'relay:opening';
const KEY_SEEN = 'relay:opening-seen';

function readOff(): boolean {
  try { return localStorage.getItem(KEY_OFF) === 'off'; } catch { return false; }
}

/** True when the owner turned the opening sequence off. */
export const openingOff = signal(readOff());

export function setOpening(on: boolean): void {
  openingOff.value = !on;
  try { if (on) localStorage.removeItem(KEY_OFF); else localStorage.setItem(KEY_OFF, 'off'); } catch { /* storage refused */ }
}

/** Whether to play now, and mark it as played for this session. */
export function claimOpening(): boolean {
  if (openingOff.value) return false;
  if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    if (sessionStorage.getItem(KEY_SEEN)) return false;
    sessionStorage.setItem(KEY_SEEN, '1');
    // The opening lands on the masthead, so the masthead's own letter rise is skipped.
    sessionStorage.setItem('relay:intro', '1');
  } catch { /* storage refused: play once per page load */ }
  return true;
}
