// The opening sequence on the cover: on by default, once per session, never with
// reduced motion. The owner can turn it off in Settings.
import { computed, signal } from '@preact/signals';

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

/**
 * Where the opening is: 'shots' and 'word' keep the main thread free for the
 * animation, 'mount' lets the app render beneath the held word, 'land' moves the
 * word onto the masthead, 'done' means it is gone (or never played).
 */
export type OpeningPhase = 'shots' | 'word' | 'mount' | 'land' | 'done';
export const openingPhase = signal<OpeningPhase>('done');

/** The app's pages wait while the opening needs every frame. */
export const holdContent = computed(() => openingPhase.value === 'shots' || openingPhase.value === 'word');
/** WebGL decoration waits until the opening has gone. */
export const openingActive = computed(() => openingPhase.value !== 'done');

/** Whether to play now, and mark it as played for this session. Call once, before the first render. */
export function claimOpening(): boolean {
  if (openingOff.value) return false;
  if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    if (sessionStorage.getItem(KEY_SEEN)) return false;
    sessionStorage.setItem(KEY_SEEN, '1');
    // The opening lands on the masthead, so the masthead's own letter rise is skipped.
    sessionStorage.setItem('relay:intro', '1');
  } catch { /* storage refused: play once per page load */ }
  openingPhase.value = 'shots';
  return true;
}
