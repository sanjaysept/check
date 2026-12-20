import { useEffect, useRef, useState } from 'preact/hooks';
import { SOURCES } from '../../shared/sources.ts';
import { CATEGORIES } from '../../shared/categories.ts';
import * as api from '../app/api.ts';
import { host, relTime } from '../app/format.ts';
import { IconClose } from './icons.tsx';

type Row = { id: string; name: string; homepage: string; categories: string[]; kind: string; reliability: string; fetch: string; status: string | null; error: string | null; checked: string | null; enabled: boolean };

const fromRegistry = (): Row[] => SOURCES.map((s) => ({ id: s.id, name: s.name, homepage: s.homepage, categories: s.categories, kind: s.kind, reliability: s.reliability, fetch: s.fetch, status: null, error: null, checked: null, enabled: true }));

/** Globe tap target: every source the research reads, grouped by volume, with health. */
export function SourceExplorer({ onClose }: { onClose: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Row[]>(fromRegistry);
  const [cat, setCat] = useState<string>('all');
  useEffect(() => {
    dlg.current?.showModal();
    if (api.mode.value === 'live') {
      api.getSources().then((r) => setRows(r.sources.map((s) => ({
        id: s.id, name: s.name, homepage: s.homepage, categories: s.categories, kind: s.kind, reliability: s.reliability, fetch: s.fetch,
        status: s.last_status, error: s.last_error, checked: s.last_checked_at, enabled: !!s.enabled,
      })))).catch(() => {});
    }
  }, []);
  const shown = rows.filter((r) => cat === 'all' || r.categories.includes(cat));
  const failing = rows.filter((r) => r.status === 'error').length;
  return (
    <dialog class="sheet theme-today" ref={dlg} onClose={onClose} aria-labelledby="src-title" onClick={(e) => { if (e.target === dlg.current) dlg.current?.close(); }}>
      <div class="sheet-inner">
        <div class="topbar">
          <h2 class="topbar-title" id="src-title">Sources</h2>
          <button class="icon-btn" onClick={() => dlg.current?.close()} aria-label="Close sources"><IconClose /></button>
        </div>
        <p class="micro muted" style={{ margin: '12px 0 0' }}>
          {rows.length} sources. {failing ? `${failing} failed on the last check. ` : ''}Feed sources are collected every morning; the others are read by the research task. Official and primary sources rank first.
        </p>
        <div class="filters" role="group" aria-label="Volume">
          <button class="chip" aria-pressed={cat === 'all'} onClick={() => setCat('all')}>All</button>
          {CATEGORIES.map((c) => <button class="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.short}</button>)}
        </div>
        <ul class="source-list">
          {shown.map((s) => (
            <li>
              <a href={s.homepage} target="_blank" rel="noopener noreferrer">
                <span class="src-title">{s.status === 'error' && <span class="status-dot status-warn" aria-label="Failing" />}{s.name}</span>
                <span class="src-host">{host(s.homepage)}{s.fetch === 'routine' ? ', read by the research task' : ', feed'}{s.checked ? `, checked ${relTime(s.checked)}` : ''}{s.error ? `. ${s.error}` : ''}{!s.enabled ? ', disabled' : ''}</span>
                <span class="src-kind tag ghost">{s.reliability}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}
