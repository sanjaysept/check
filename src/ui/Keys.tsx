import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { assistantOpen } from '../app/layout.ts';
import { openingActive } from '../app/opening.ts';
import { VOLUMES, go, goBack, route, volumeHref } from '../app/router.ts';
import { closeAssistant, openAssistant } from './Assistant.tsx';
import { IconClose } from './icons.tsx';

export const keysOpen = signal(false);

/** Everything a list can move through: stories, volumes and the cover's headlines. */
const ROWS = '#main .row-btn, #main .cat-row a, #main .deck-list button';

/** Next or previous row. Beside a reading pane the row opens as the focus lands on it. */
function step(by: 1 | -1) {
  const rows = [...document.querySelectorAll<HTMLElement>(ROWS)].filter((el) => el.offsetParent);
  if (!rows.length) return;
  const focused = rows.indexOf(document.activeElement as HTMLElement);
  const at = focused >= 0 ? focused : rows.findIndex((el) => el.getAttribute('aria-current') === 'true');
  const next = rows[at < 0 ? (by > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, at + by))]!;
  next.focus();
  if (next.dataset.follow !== undefined) next.click();
}

function onKey(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || openingActive.value) return;
  const el = e.target as HTMLElement | null;
  if (el?.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
  const { name, volume } = route.value;
  const inRows = !!el?.matches?.(ROWS);
  switch (e.key) {
    case '1': case '2': case '3': go(volumeHref[VOLUMES[Number(e.key) - 1]!]); break;
    case '/': go('#/search'); break;
    case 'a': case 'A': if (assistantOpen.value) closeAssistant(); else openAssistant(); break;
    case 'j': case 'J': step(1); break;
    case 'k': case 'K': step(-1); break;
    case 'ArrowDown': if (!inRows) return; step(1); break;
    case 'ArrowUp': if (!inRows) return; step(-1); break;
    case 'ArrowRight': case 'ArrowLeft':
      if (name !== 'today') return;
      document.querySelector<HTMLButtonElement>(`.deck-nav [aria-label="${e.key === 'ArrowRight' ? 'Next' : 'Previous'} story"]`)?.click();
      break;
    case 's': case 'S': {
      // Only a story that can be seen: the open one, else the lead on the cover.
      const seen = [...document.querySelectorAll<HTMLElement>('#main .article [data-save], #main .deck-card:not([inert]) [data-save]')]
        .find((b) => { const r = b.closest('.article, .deck-card')!.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
      if (e.repeat || !seen) return;
      seen.click();
      break;
    }
    case 'Escape':
      // The assistant closes itself first; then Escape leaves a page that has a way back.
      if (assistantOpen.value || ['today', 'topics', 'saved'].includes(name)) return;
      goBack(volumeHref[volume]);
      break;
    case '?': keysOpen.value = true; break;
    default: return;
  }
  e.preventDefault();
}

const LIST: [string[], string][] = [
  [['1', '2', '3'], 'Today, Topics, Saved'],
  [['J', 'K'], 'Next or previous story in a list'],
  [['←', '→'], 'Turn the lead stories on Today'],
  [['Enter'], 'Open the story you are on'],
  [['S'], 'Save the story in view, or remove it'],
  [['/'], 'Search'],
  [['A'], 'Open or close the assistant'],
  [['Esc'], 'Close, or go back'],
  [['?'], 'Show this list'],
];

/** Keyboard control for a PC (or an iPad with a keyboard), and the sheet that lists it. */
export function Keys() {
  const dlg = useRef<HTMLDialogElement>(null);
  // Capture runs before the assistant's own Escape, so one press never does two things.
  useEffect(() => { window.addEventListener('keydown', onKey, true); return () => window.removeEventListener('keydown', onKey, true); }, []);
  const open = keysOpen.value;
  useEffect(() => { if (open) dlg.current?.showModal(); }, [open]);
  if (!open) return null;
  return (
    <dialog class="sheet keys theme-today" ref={dlg} onClose={() => { keysOpen.value = false; }} aria-labelledby="keys-title" onClick={(e) => { if (e.target === dlg.current) dlg.current?.close(); }}>
      <div class="sheet-inner">
        <div class="topbar">
          <h2 class="topbar-title" id="keys-title">Keyboard</h2>
          <button class="icon-btn" onClick={() => dlg.current?.close()} aria-label="Close keyboard shortcuts"><IconClose /></button>
        </div>
        <dl class="keys-list">
          {LIST.map(([keys, text]) => <div><dt>{keys.map((k) => <kbd>{k}</kbd>)}</dt><dd>{text}</dd></div>)}
        </dl>
      </div>
    </dialog>
  );
}
