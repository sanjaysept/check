// One place decides how much room there is, so the shell, the lists and the styles agree.
import { computed, signal } from '@preact/signals';
import { route } from './router.ts';

/** Width of the assistant when it stands beside the page on a PC (`.assistant[data-dock]`). */
export const DOCK_WIDTH = 400;

const read = () => (typeof innerWidth === 'undefined' ? { w: 0, h: 0 } : { w: innerWidth, h: innerHeight });
const viewport = signal(read());
if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => {
    const v = read();
    if (v.w !== viewport.value.w || v.h !== viewport.value.h) viewport.value = v;
  });
}

export const assistantOpen = signal(false);

/** A PC-sized window. The height test keeps large phones on their side out. */
export const desk = computed(() => viewport.value.w >= 1280 && viewport.value.h >= 501);
export const docked = computed(() => desk.value && assistantOpen.value);

export const spineWidth = computed(() => (viewport.value.w < 1440 ? 48 : 58));
export const indexWidth = computed(() => (viewport.value.w < 1440 ? 224 : viewport.value.w < 1800 ? 264 : 304));

/**
 * The topic index: beside the cover from 1100 px, and on a PC beside every page that does not
 * already list the volumes. A story keeps the room for its facts until the window is very wide.
 */
export const showIndex = computed(() => {
  const { w, h } = viewport.value, name = route.value.name;
  if (docked.value) return false;
  if (name === 'today') return w >= 1100 && h >= 501;
  if (!desk.value || name === 'topics') return false;
  return name !== 'article' || w >= 1700;
});

/** Room for two columns inside the open volume. */
export const roomy = computed(() => desk.value
  && viewport.value.w - 3 * spineWidth.value - (docked.value ? DOCK_WIDTH : showIndex.value ? indexWidth.value : 0) >= 880);
