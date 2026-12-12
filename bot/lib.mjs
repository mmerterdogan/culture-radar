// I/O for the bot: public data from the repo, personal state from the private repo, Telegram.
// Logs of a public repository are public: never print message text, titles of saved events or ids of people.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyState, merge } from '../site/js/state-merge.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;

const readJson = async (file, fallback) => {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
};

export async function loadData() {
  const data = path.join(ROOT, 'data');
  const [file, categories, community, guideFiles] = await Promise.all([
    readJson(path.join(data, 'events.json'), { events: [] }),
    readJson(path.join(data, 'kategoriler.json'), null),
    readJson(path.join(data, 'communities.json'), { communities: [] }),
    readJson(path.join(data, 'guides', 'index.json'), []),
  ]);
  return { events: file.events, generated_at: file.generated_at, cats: categories.categories, groups: categories.groups, communities: community.communities, guides: guideFiles };
}

/* ---------- state store: private GitHub repo, or a folder for local testing ---------- */
export function openStore() {
  if (env.STATE_DIR) return fileStore(env.STATE_DIR);
  if (env.STATE_PAT && env.STATE_REPO) return githubStore(env.STATE_REPO, env.STATE_PAT);
  return null;
}

function fileStore(dir) {
  return {
    async read(name, fallback) { return readJson(path.join(dir, name), fallback); },
    async write(name, value) {
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, name), JSON.stringify(value, null, 1));
    },
  };
}

export function githubStore(repo, token, fetcher = fetch) {
  const shas = {};
  const call = (name, init = {}) => fetcher(`https://api.github.com/repos/${repo}/contents/${name}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'culture-radar' },
  });
  const read = async (name, fallback) => {
    const r = await call(name);
    if (r.status === 404) { delete shas[name]; return fallback; }
    if (!r.ok) throw new Error(`state repo okunamadı: HTTP ${r.status}`);
    const body = await r.json();
    shas[name] = body.sha;
    return JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'));
  };
  return {
    read,
    async write(name, value, combine = (remote, mine) => mine) {
      let next = value;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const r = await call(name, {
          method: 'PUT',
          body: JSON.stringify({ message: 'bot sync', content: Buffer.from(JSON.stringify(next, null, 1)).toString('base64'), ...(shas[name] && { sha: shas[name] }) }),
        });
        if (r.ok) { shas[name] = (await r.json()).content?.sha; return next; }
        if (r.status !== 409 && r.status !== 422) throw new Error(`state repo yazılamadı: HTTP ${r.status}`);
        next = combine(await read(name, null), next); // someone else wrote first
      }
      throw new Error('state repo yazılamadı: sürekli çakışma');
    },
  };
}

/** Personal files with their merge rules. */
export async function loadPersonal(store) {
  const empty = { state: emptyState(), sent: { keys: {} }, inbox: [] };
  if (!store) return empty;
  const [state, sent, inbox] = await Promise.all([
    store.read('state.json', null), store.read('sent_log.json', null), store.read('notifications.json', null),
  ]);
  return { state: merge(emptyState(), state), sent: sent ?? empty.sent, inbox: inbox ?? [], had: { state: JSON.stringify(state), sent: JSON.stringify(sent), inbox: JSON.stringify(inbox) } };
}

export async function savePersonal(store, p) {
  if (!store) return;
  if (JSON.stringify(p.state) !== p.had?.state) await store.write('state.json', p.state, (remote, mine) => merge(remote, mine));
  if (JSON.stringify(p.sent) !== p.had?.sent) {
    await store.write('sent_log.json', p.sent, (remote, mine) => ({ ...remote, ...mine, keys: { ...remote?.keys, ...mine.keys } }));
  }
  if (JSON.stringify(p.inbox) !== p.had?.inbox) {
    await store.write('notifications.json', p.inbox, (remote, mine) => {
      const all = new Map([...(remote ?? []), ...mine].map((n) => [n.id, n]));
      return [...all.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-200);
    });
  }
}

/* ---------- Telegram ---------- */
export function telegram(token = env.TELEGRAM_TOKEN, fetcher = fetch) {
  const call = async (method, body) => {
    const r = await fetcher(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const out = await r.json().catch(() => ({}));
    if (!out.ok) throw new Error(`Telegram ${method}: ${r.status} ${out.description ?? ''}`); // never include the URL (token)
    return out.result;
  };
  return {
    call,
    async send(chatId, message) {
      await call('sendMessage', {
        chat_id: chatId, text: message.text, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
        ...(message.keyboard?.length && { reply_markup: { inline_keyboard: message.keyboard } }),
      });
    },
  };
}
