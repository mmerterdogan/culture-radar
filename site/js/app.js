import { scoreEvent, dayKey, isOn, settingsOf, DEFAULT_SETTINGS } from './scoring.js';
import { state, mark, updateSettings, connect, replaceState, readRemote, syncInfo, push, onChange } from './store.js';
import { icsFile, esc, niceDay } from './ui.js';
import { home, discover, detail, drawMap, renderGuide, hashFor } from './views/events.js';
import { communities, growth, inbox, settings, settingsPatch } from './views/pages.js';

const main = document.getElementById('main');
const json = async (path, fallback) => {
  try {
    const r = await fetch(path, { cache: 'no-cache' });
    return r.ok ? await r.json() : fallback;
  } catch { return fallback; }
};

let events = [];
let cats = {};
const data = { guides: [], communities: [], groups: {}, inbox: null };

function route() {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  const params = Object.fromEntries(new URLSearchParams(query ?? ''));
  const [name, id] = path.split('/');
  return { name: name || 'ana', id, params };
}

const VIEWS = { ana: home, kesfet: discover, e: detail, topluluklar: communities, gelisim: growth, bildirimler: inbox, ayarlar: settings };

let lastPath = '';
function render() {
  const { name, id, params } = route();
  const view = VIEWS[name] ?? home;
  const ctx = { events, cats, data, id, params };
  const path = `${name}/${id ?? ''}`;
  const focused = document.activeElement?.closest?.('form')?.id && document.activeElement.name;
  const formId = document.activeElement?.closest?.('form')?.id;
  const open = [...main.querySelectorAll('details')].map((d) => d.open);
  main.innerHTML = view(ctx);
  if (path === lastPath) main.querySelectorAll('details').forEach((d, i) => { if (open[i] !== undefined) d.open = open[i]; });
  if (focused && path === lastPath) main.querySelector(`#${formId} [name="${CSS.escape(focused)}"]`)?.focus();
  if (path !== lastPath) {
    window.scrollTo(0, 0);
    if (lastPath) main.focus({ preventScroll: true });
    lastPath = path;
  }
  for (const a of document.querySelectorAll('.masthead nav a')) {
    const target = a.getAttribute('href').replace(/^#\/?/, '') || 'ana';
    a.toggleAttribute('aria-current', target === name);
  }
  unread();
  if (name === 'kesfet' && params.gorunum === 'harita') drawMap(ctx);
  if (name === 'e') afterDetail(params);
}

async function afterDetail(params) {
  const el = document.querySelector('[data-guide]');
  if (el) {
    const guide = await json(`data/guides/${encodeURIComponent(el.dataset.guide)}.json`, null);
    el.innerHTML = guide ? renderGuide(guide) : '<p class="note">Rehber yüklenemedi.</p>';
    if (params.rehber) el.scrollIntoView();
  }
  if (params.benzer) document.getElementById('benzer')?.scrollIntoView();
}

function unread() {
  const badge = document.getElementById('unread');
  const n = (data.inbox ?? []).filter((x) => !isOn(state, 'read', x.id)).length;
  badge.textContent = n;
  badge.hidden = !n;
}

const byId = (id) => events.find((e) => e.id === id);

function download(name, type, content) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([content], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

main.addEventListener('click', (event) => {
  const button = event.target.closest('[data-act]');
  if (!button) return;
  const { act, id } = button.dataset;
  const ev = byId(id);
  if (['favorites', 'reminders', 'hidden', 'follows'].includes(act)) {
    mark(act, id, !isOn(state, act, id), ev ? { title: ev.title, category: ev.category } : {});
  } else if (act === 'attended') {
    const on = !isOn(state, 'attended', id);
    const session = ev?.sessions.find((s) => s.start.slice(0, 10) <= dayKey()) ?? ev?.sessions[0];
    const date = session?.end || session?.start.slice(0, 10) > dayKey() ? dayKey() : session?.start.slice(0, 10);
    mark('attended', id, on, on && ev ? { title: ev.title, category: ev.category, date } : {});
  } else if (act === 'ics' && ev) {
    download('etkinlik.ics', 'text/calendar', icsFile(ev));
  } else if (act === 'copy') {
    const box = document.getElementById(id);
    navigator.clipboard.writeText(box.value).then(() => { button.textContent = 'Kopyalandı'; });
  } else if (act === 'more') {
    const r = route();
    location.replace(`${hashFor(r.params)}${hashFor(r.params).includes('?') ? '&' : '?'}n=${id}`);
  } else if (act === 'read') {
    mark('read', id, true);
  } else if (act === 'readall') {
    for (const n of data.inbox ?? []) if (!isOn(state, 'read', n.id)) mark('read', n.id, true);
  } else if (act === 'reset') {
    updateSettings(structuredClone(DEFAULT_SETTINGS));
  } else if (act === 'disconnect') {
    data.inbox = null;
    connect('', '');
  } else if (act === 'export') {
    download('culture-radar-yedek.json', 'application/json', JSON.stringify(state, null, 1));
  }
});

main.addEventListener('change', async (event) => {
  const el = event.target;
  if (el.id === 'import' && el.files[0]) {
    try {
      const next = JSON.parse(await el.files[0].text());
      if (!next.marks) throw new Error('bu dosya bir Culture Radar yedeği değil');
      replaceState(next);
    } catch (error) { window.alert(`Yedek okunamadı: ${error.message}`); }
    return;
  }
  const form = el.closest('form');
  if (form?.id === 'filters') {
    const next = Object.fromEntries(new FormData(form));
    const { params } = route();
    location.hash = hashFor({ ...next, gorunum: params.gorunum, ay: params.ay });
  } else if (form?.id === 'settings') {
    updateSettings(settingsPatch(form));
  }
});

main.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (event.target.id !== 'sync') return;
  const form = new FormData(event.target);
  const repo = String(form.get('repo')).trim();
  const token = String(form.get('token')).trim() || syncInfo()?.token;
  await connect(repo, token);
  await loadInbox();
  render();
});

async function loadInbox() {
  if (!syncInfo()) return;
  try {
    const remote = await readRemote('notifications.json');
    data.inbox = remote.data ?? [];
  } catch { data.inbox = null; }
}

async function start() {
  const [file, categories, community, guides, sources] = await Promise.all([
    json('data/events.json', null), json('data/kategoriler.json', null), json('data/communities.json', { communities: [] }),
    json('data/guides/index.json', []), json('data/source_health.json', {}),
  ]);
  if (!file || !categories) {
    main.innerHTML = '<h1>Program yüklenemedi</h1><p>Veri dosyası okunamadı. Sayfayı yenile; sorun sürerse KURULUM.md içindeki sorun giderme bölümüne bak.</p>';
    return;
  }
  events = file.events;
  cats = categories.categories;
  Object.assign(data, {
    generated_at: file.generated_at, stats: file.stats, warnings: file.warnings, groups: categories.groups,
    communities: community.communities ?? [], guides, sources,
    // events seen in the very first scan are not "new"
    first_run: events.reduce((min, e) => (e.first_seen < min ? e.first_seen : min), '9'),
  });
  window.CR = { cats, scoreOne: (ev) => scoreEvent(ev, cats, state, settingsOf(state)) };
  document.getElementById('foot').innerHTML = `<p>Son güncelleme ${esc(niceDay(file.generated_at))} ${esc(file.generated_at.slice(11, 16))}, İstanbul saati. Bilgiler kaynak sitelerden derlenir; gitmeden önce resmî sayfayı kontrol et.</p>`;
  onChange(render);
  window.addEventListener('hashchange', render);
  render();
  if (syncInfo()) { await push(); await loadInbox(); render(); }
}

start();
