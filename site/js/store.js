// Personal state lives in this browser. If a GitHub token is entered, it is also synced with the
// private state repository so the Telegram bot and other devices see the same favourites.
import { emptyState, merge, setMark, setSettings } from './state-merge.js';

const KEY = 'cr-state';
const SYNC = 'cr-sync';
const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};

export let state = merge(emptyState(), read(KEY, null));
export const syncInfo = () => read(SYNC, null); // {repo, token}
export let syncStatus = '';
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());

const save = () => localStorage.setItem(KEY, JSON.stringify(state));

export function mark(kind, id, on, data) {
  setMark(state, kind, id, on, data);
  save(); emit(); schedulePush();
}

export function updateSettings(patch) {
  setSettings(state, patch);
  save(); emit(); schedulePush();
}

export function replaceState(next) {
  state = merge(emptyState(), next);
  save(); emit(); schedulePush();
}

export function connect(repo, token) {
  if (!repo || !token) { localStorage.removeItem(SYNC); syncStatus = ''; emit(); return Promise.resolve(); }
  localStorage.setItem(SYNC, JSON.stringify({ repo, token }));
  return push();
}

const b64 = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const unb64 = (data) => new TextDecoder().decode(Uint8Array.from(atob(data.replace(/\n/g, '')), (c) => c.charCodeAt(0)));

async function api(path, init = {}) {
  const info = syncInfo();
  return fetch(`https://api.github.com/repos/${info.repo}/contents/${path}`, {
    ...init,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${info.token}`, Accept: 'application/vnd.github+json', ...init.headers },
  });
}

export async function readRemote(path) {
  if (!syncInfo()) return null;
  const r = await api(path);
  if (r.status === 404) return { data: null, sha: null };
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  const body = await r.json();
  return { data: JSON.parse(unb64(body.content)), sha: body.sha };
}

export async function push(tries = 3) {
  if (!syncInfo()) return;
  try {
    const remote = await readRemote('state.json');
    const merged = merge(remote.data, state);
    state = merged; save();
    if (JSON.stringify(remote.data) !== JSON.stringify(merged)) {
      const r = await api('state.json', {
        method: 'PUT',
        body: JSON.stringify({ message: 'site sync', content: b64(JSON.stringify(merged, null, 1)), ...(remote.sha && { sha: remote.sha }) }),
      });
      if ((r.status === 409 || r.status === 422) && tries > 1) return push(tries - 1); // someone else wrote first
      if (!r.ok) throw new Error(`GitHub ${r.status}`);
    }
    syncStatus = `Eşitlendi ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
  } catch (error) {
    syncStatus = `Eşitlenemedi: ${error.message}. Değişiklikler bu tarayıcıda duruyor.`;
  }
  emit();
}

let timer;
function schedulePush() {
  if (!syncInfo()) return;
  clearTimeout(timer);
  timer = setTimeout(push, 1500);
}
