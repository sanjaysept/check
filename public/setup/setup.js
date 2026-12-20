import { generateAll } from './gen.js';
const KEYS = ['OWNER_PASSPHRASE_HASH', 'INGEST_TOKEN', 'ANSWER_TOKEN', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'];
const copy = async (text, btn) => { try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy'; }, 1500); } catch { btn.textContent = 'Select and copy'; } };
document.getElementById('gen').addEventListener('click', async (e) => {
  e.currentTarget.textContent = 'Generate a new set';
  const s = await generateAll();
  document.getElementById('passphrase').textContent = s.passphrase;
  const box = document.getElementById('secrets');
  box.replaceChildren(...KEYS.map((k) => {
    const row = document.createElement('div'); row.className = 'row';
    const label = document.createElement('span'); label.textContent = k;
    const code = document.createElement('code'); code.textContent = s[k];
    const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Copy';
    btn.addEventListener('click', () => copy(s[k], btn));
    row.append(label, code, btn); return row;
  }));
  document.querySelector('[data-copy="passphrase"]').onclick = (ev) => copy(s.passphrase, ev.currentTarget);
  document.getElementById('out').hidden = false;
});
