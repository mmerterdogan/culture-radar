// Personal scoring and selection. Pure functions: the site, the Telegram bot and the reports import this file.

export const CRITERIA = {
  culture: 'Genel kültüre katkı',
  novelty: 'Yeni deneyim',
  social: 'Sosyalleşme',
  quality: 'Kalite ve güvenilir düzenleyen',
  uniqueness: 'Özgünlük',
  value: 'Fiyat / değer',
  access: 'Erişim',
};

export const DEFAULT_SETTINGS = {
  weights: { culture: 25, novelty: 20, social: 15, quality: 15, uniqueness: 10, value: 10, access: 5 },
  mix: { interest: 50, untried: 30, surprise: 20 },
  // a starting guess, editable on the settings page
  interests: ['dusunce', 'bilim', 'sahne.tiyatro', 'gorsel', 'miras'],
  budget: null, // TL per event; null = no limit
  showChild: false,
  notify: { instant: true, weekly: true, weekend: true, monthly: true, threshold: 72, maxPerDay: 4, mutedGroups: [] },
  quiet: { from: '23:00', to: '08:00' },
};

const TR = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'İ': 'i', 'â': 'a', 'î': 'i', 'û': 'u' };
export const fold = (s) => String(s ?? '').replace(/[çğıöşüİâîû]/g, (c) => TR[c]).toLowerCase()
  .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

export const groupOf = (cat) => cat.split('.')[0];

export function settingsOf(state) {
  const s = state?.settings?.value ?? {};
  return {
    ...DEFAULT_SETTINGS, ...s,
    weights: { ...DEFAULT_SETTINGS.weights, ...s.weights },
    mix: { ...DEFAULT_SETTINGS.mix, ...s.mix },
    notify: { ...DEFAULT_SETTINGS.notify, ...s.notify },
    quiet: { ...DEFAULT_SETTINGS.quiet, ...s.quiet },
  };
}

export const marks = (state, kind) =>
  Object.entries(state?.marks?.[kind] ?? {}).filter(([, v]) => v.on).map(([id, v]) => ({ id, ...v }));
export const isOn = (state, kind, id) => Boolean(state?.marks?.[kind]?.[id]?.on);

export function attendedCounts(state) {
  const n = {};
  for (const a of marks(state, 'attended')) if (a.category) n[a.category] = (n[a.category] ?? 0) + 1;
  return n;
}

export const isInterest = (cat, settings) =>
  settings.interests.includes(cat) || settings.interests.includes(groupOf(cat));

/* ---------- time (Europe/Istanbul is UTC+3 all year) ---------- */
export const istNow = (now = new Date()) => new Date(now.getTime() + 3 * 3600e3).toISOString().slice(0, 16) + '+03:00';
export const dayKey = (now = new Date()) => istNow(now).slice(0, 10);
export const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
export const weekday = (day) => (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7; // Monday = 0

const sessionOpen = (s, now) => {
  if (s.end) return s.end.slice(0, 10) >= now.slice(0, 10);
  if (s.date_only) return s.start.slice(0, 10) >= now.slice(0, 10);
  return s.start >= now;
};

export const nextSession = (ev, now = istNow()) => (ev.sessions ?? []).find((s) => sessionOpen(s, now)) ?? null;

/** Is there a chance to go between two days (inclusive)? Running exhibitions count. */
export function onDays(ev, from, to, now = istNow()) {
  return (ev.sessions ?? []).some((s) => {
    if (!sessionOpen(s, now)) return false;
    const a = s.start.slice(0, 10);
    const b = (s.end ?? s.start).slice(0, 10);
    return a <= to && b >= from;
  });
}

export function weekendRange(today) {
  const w = weekday(today);
  const saturday = addDays(today, w === 6 ? -1 : 5 - w);
  return [w >= 5 ? today : saturday, addDays(saturday, 1)];
}

/* ---------- score ---------- */
export function scoreEvent(ev, cats, state, settings = settingsOf(state), counts = attendedCounts(state)) {
  const cat = cats[ev.category] ?? cats.diger;
  const seen = counts[ev.category] ?? 0;
  const novelty = seen === 0 ? 0.5 + 0.5 * cat.rarity : Math.max(0.1, cat.rarity - 0.2 * seen);
  const values = { ...ev.subs, novelty };
  const totalWeight = Object.values(settings.weights).reduce((a, b) => a + Number(b), 0) || 1;
  const parts = Object.keys(CRITERIA).map((key) => {
    const max = (Number(settings.weights[key]) / totalWeight) * 100;
    return { key, label: CRITERIA[key], max: Math.round(max), points: Math.round(max * (values[key] ?? 0)) };
  });
  const total = Math.round(Object.keys(CRITERIA).reduce(
    (sum, key) => sum + (Number(settings.weights[key]) / totalWeight) * 100 * (values[key] ?? 0), 0));

  const interest = isInterest(ev.category, settings);
  const bucket = interest ? 'interest' : cat.rarity >= 0.65 ? 'surprise' : 'untried';

  const reasons = (ev.reasons ?? []).map(([, text]) => text);
  if (interest) reasons.unshift(`İlgi alanlarında: ${cat.label}`);
  else if (seen === 0) reasons.unshift(`${cat.label} için henüz katılım işaretlemedin: yeni bir alan`);
  if (settings.budget != null && ev.price_min > settings.budget) reasons.push(`Bütçe sınırının (${settings.budget} TL) üstünde`);
  return { total, parts, reasons, bucket };
}

/** Upcoming, not cancelled, not hidden; scored for this person and sorted. */
export function rank(events, cats, state, now = istNow()) {
  const settings = settingsOf(state);
  const counts = attendedCounts(state);
  return events
    .filter((ev) => nextSession(ev, now)
      && ev.status !== 'iptal' && ev.status !== 'ertelendi' && !ev.missing
      && !isOn(state, 'hidden', ev.id)
      && (settings.showChild || !ev.child))
    .map((ev) => ({ ...ev, score: scoreEvent(ev, cats, state, settings, counts) }))
    .sort((a, b) => b.score.total - a.score.total
      || b.confidence - a.confidence
      || nextSession(a, now).start.localeCompare(nextSession(b, now).start));
}

const overBudget = (ev, settings) => settings.budget != null && ev.price_min != null && ev.price_min > settings.budget;

/** n picks following the discovery ratios, at most `perCat` from one category. */
export function mixPicks(ranked, n, settings, perCat = 2) {
  const pool = ranked.filter((ev) => ev.status !== 'tukendi' && !overBudget(ev, settings));
  const total = settings.mix.interest + settings.mix.untried + settings.mix.surprise || 1;
  const quota = {
    interest: Math.round((n * settings.mix.interest) / total),
    untried: Math.round((n * settings.mix.untried) / total),
  };
  quota.surprise = Math.max(0, n - quota.interest - quota.untried);
  const picked = [];
  const perCategory = {};
  const titles = new Set();
  const take = (ev) => {
    const key = fold(ev.title);
    if (picked.length >= n || titles.has(key) || (perCategory[ev.category] ?? 0) >= perCat) return false;
    picked.push(ev);
    titles.add(key);
    perCategory[ev.category] = (perCategory[ev.category] ?? 0) + 1;
    return true;
  };
  for (const bucket of ['interest', 'untried', 'surprise']) {
    let left = quota[bucket];
    for (const ev of pool) {
      if (left <= 0) break;
      if (ev.score.bucket === bucket && take(ev)) left -= 1;
    }
  }
  for (const ev of pool) if (picked.length < n && !picked.includes(ev)) take(ev);
  return picked.sort((a, b) => b.score.total - a.score.total);
}

const distinct = (list, n, perCat = 3) => {
  const out = [];
  const seenTitle = new Set();
  const perCategory = {};
  for (const ev of list) {
    const key = fold(ev.title);
    if (seenTitle.has(key) || (perCategory[ev.category] ?? 0) >= perCat) continue;
    seenTitle.add(key);
    perCategory[ev.category] = (perCategory[ev.category] ?? 0) + 1;
    out.push(ev);
    if (out.length >= n) break;
  }
  return out;
};

export const SPECIAL_LISTS = [
  ['hafta', 'Haftanın en iyileri', (e, c) => onDays(e, c.today, addDays(c.today, 7), c.now) && !e.ongoing],
  ['kacirma', 'Mutlaka değerlendir', (e) => e.score.total >= 65 && (e.tags.includes('nadir') || e.tags.includes('festival') || e.tags.includes('tek_seferlik')) && e.subs.culture >= 0.75],
  ['ucretsiz', 'Ücretsiz ve nitelikli', (e) => e.is_free === true && e.subs.culture >= 0.55],
  ['ilk', 'İlk kez deneyebileceklerin', (e, c) => !c.counts[e.category] && c.cats[e.category].rarity >= 0.65],
  ['tek', 'Tek başına rahatça gidilir', (e) => e.tags.includes('tek_basina') && e.subs.culture >= 0.65],
  ['arkadas', 'Arkadaşlarla', (e) => e.tags.includes('arkadasla')],
  ['tanisma', 'Yeni insanlarla tanışmak için', (e) => e.tags.includes('tanisma') && !e.online],
  ['zihin', 'Zihin açan', (e) => ['dusunce', 'bilim'].includes(groupOf(e.category))],
  ['nadir', 'Nadir fırsatlar', (e) => e.tags.includes('nadir') || e.tags.includes('festival')],
  ['satis', 'Kontenjanı sınırlı', (e) => e.tags.includes('kontenjan') && e.status !== 'tukendi'],
  ['uzun', 'Uzun süre devam edenler', (e) => e.tags.includes('surekli') || e.tags.includes('duzenli')],
];

export function specialList(id, ranked, cats, state, n = 8, now = istNow()) {
  const entry = SPECIAL_LISTS.find(([key]) => key === id);
  if (!entry) return [];
  const ctx = { now, today: now.slice(0, 10), counts: attendedCounts(state), cats };
  return distinct(ranked.filter((e) => entry[2](e, ctx)), n);
}

/* ---------- monthly plan: one slot per kind per week ---------- */
const PLAN_SLOTS = [
  ['Sahne ve müzik', (c) => ['sahne', 'muzik'].includes(groupOf(c)) && c !== 'muzik.elektronik'],
  ['Düşünce ve bilim', (c) => ['dusunce', 'bilim', 'sinema'].includes(groupOf(c))],
  ['Görmek ve gezmek', (c) => ['gorsel', 'miras'].includes(groupOf(c))],
  ['İnsanlarla', (c) => ['sosyal', 'atolye', 'doga', 'yasam'].includes(groupOf(c))],
];

export function monthPlan(ranked, state, month, now = istNow()) {
  const counts = attendedCounts(state);
  const settings = settingsOf(state);
  const used = new Set();
  const start = now.slice(0, 10) > `${month}-01` ? now.slice(0, 10) : `${month}-01`;
  const next = month.slice(5) === '12' ? `${Number(month.slice(0, 4)) + 1}-01` : `${month.slice(0, 5)}${String(Number(month.slice(5)) + 1).padStart(2, '0')}`;
  const last = addDays(`${next}-01`, -1);
  const weeks = [];
  for (let from = start; from <= last;) {
    const to = addDays(from, 6 - weekday(from)) > last ? last : addDays(from, 6 - weekday(from));
    const open = ranked.filter((e) => !e.ongoing && !used.has(fold(e.title)) && !overBudget(e, settings)
      && e.status !== 'tukendi' && onDays(e, from, to, now));
    const exhibitions = ranked.filter((e) => e.ongoing && !used.has(fold(e.title)) && onDays(e, from, to, now));
    const items = [];
    const add = (slot, ev) => { if (ev) { used.add(fold(ev.title)); items.push({ slot, ev }); } };
    for (const [label, match] of PLAN_SLOTS) {
      const pool = label === 'Görmek ve gezmek' ? [...open, ...exhibitions] : open;
      add(label, pool.find((e) => match(e.category) && !used.has(fold(e.title))));
    }
    add('Yeni bir şey', open.find((e) => !counts[e.category] && !used.has(fold(e.title)) && e.score.bucket !== 'interest'));
    weeks.push({ from, to, items });
    from = addDays(to, 1);
  }
  return weeks;
}

export function monthSummary(state, cats, month) {
  const rows = marks(state, 'attended').filter((a) => (a.date ?? '').startsWith(month));
  const byCategory = {};
  for (const a of rows) byCategory[a.category] = (byCategory[a.category] ?? 0) + 1;
  const earlier = new Set(marks(state, 'attended').filter((a) => (a.date ?? '') < month).map((a) => a.category));
  return {
    total: rows.length,
    byCategory: Object.entries(byCategory).map(([id, count]) => ({ id, label: cats[id]?.label ?? id, count })),
    newAreas: Object.keys(byCategory).filter((c) => !earlier.has(c)).map((c) => cats[c]?.label ?? c),
    social: rows.filter((a) => (cats[a.category]?.social ?? 0) >= 0.5).length,
    untried: Object.entries(cats).filter(([id, c]) => id !== 'diger' && c.rarity >= 0.65 && !earlier.has(id) && !byCategory[id]).map(([, c]) => c.label),
    rows,
  };
}

export function similar(ev, ranked, n = 6) {
  return distinct(ranked.filter((e) => e.id !== ev.id && groupOf(e.category) === groupOf(ev.category))
    .sort((a, b) => (b.category === ev.category) - (a.category === ev.category) || b.score.total - a.score.total), n, n);
}

export function guideFor(ev, index) {
  const title = fold(ev.title);
  return index.find((g) => g.match?.title_regex && new RegExp(g.match.title_regex).test(title))
    ?? index.find((g) => g.match?.categories?.includes(ev.category))
    ?? null;
}
