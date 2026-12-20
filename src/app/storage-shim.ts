// Some host frames (sandboxed iframes) refuse Web Storage and throw on access.
// RELAY only keeps conveniences there, so fall back to memory for the visit.
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => (m.has(k) ? m.get(k)! : null),
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => { m.delete(k); },
    setItem: (k, v) => { m.set(k, String(v)); },
  };
}
for (const name of ['localStorage', 'sessionStorage'] as const) {
  try {
    const s = window[name];
    const k = '__relay_probe__';
    s.setItem(k, '1'); s.removeItem(k);
  } catch {
    try { Object.defineProperty(window, name, { value: memoryStorage(), configurable: true }); } catch { /* leave as is */ }
  }
}
export {};
