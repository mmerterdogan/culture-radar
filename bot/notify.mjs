// Which instant notifications to send now. Pure: (data, state, sent log, time) -> messages + log entries.
import { rank, settingsOf, marks, isOn, groupOf, fold, nextSession, addDays } from '../site/js/scoring.js';
import { eventMessage, listMessage, when } from './format.mjs';

export function isQuiet(now, quiet) {
  const t = now.slice(11, 16);
  const { from, to } = quiet;
  if (from === to) return false;
  return from < to ? t >= from && t < to : t >= from || t < to;
}

/** Reasons to tell the user about an event, most urgent first. */
export function candidates(data, state, sent, now) {
  const settings = settingsOf(state);
  const today = now.slice(0, 10);
  const ranked = rank(data.events, data.cats, state, now);
  const byId = new Map(ranked.map((e) => [e.id, e]));
  const out = [];
  const add = (key, kind, heading, ev, urgent = false) => { if (!sent.keys[key]) out.push({ key, kind, heading, ev, urgent }); };
  const watched = new Set([...marks(state, 'favorites'), ...marks(state, 'reminders')].map((m) => m.id));

  // changes to things the user saved: cancelled/postponed events are not in `ranked`, so look in the raw list
  for (const raw of data.events) {
    if (!watched.has(raw.id)) continue;
    const ev = byId.get(raw.id) ?? { ...raw, score: { total: 0, reasons: [] } };
    if (raw.status === 'iptal' || raw.status === 'ertelendi') {
      add(`status:${raw.id}:${raw.status}`, 'iptal', raw.status === 'iptal' ? 'Favorindeki etkinlik iptal edildi' : 'Favorindeki etkinlik ertelendi', ev, true);
    }
    for (const change of raw.changes ?? []) {
      if (change.type === 'tarih') add(`date:${raw.id}:${change.to.join(',')}`, 'tarih', 'Favorindeki etkinliğin tarihi değişti', ev, true);
    }
  }
  // reminders: the day before, and the morning of
  for (const m of marks(state, 'reminders')) {
    const ev = byId.get(m.id);
    const s = ev && nextSession(ev, now);
    if (!s) continue;
    const day = (s.end ?? s.start).slice(0, 10);
    if (day === addDays(today, 1)) add(`remind:${m.id}:${day}:1`, 'hatirlatma', s.end ? 'Yarın son gün' : 'Yarın', ev, true);
    else if (day === today) add(`remind:${m.id}:${day}:0`, 'hatirlatma', s.end ? 'Bugün son gün' : 'Bugün', ev, true);
  }

  // newly listed events (never the backlog that existed when the bot started)
  const followed = new Set(data.communities.filter((c) => isOn(state, 'follows', c.id))
    .flatMap((c) => [c.name, ...(c.organizers ?? [])].map(fold)));
  const muted = new Set(settings.notify.mutedGroups);
  for (const ev of ranked) {
    if (!sent.baseline || ev.first_seen <= sent.baseline || ev.status === 'tukendi') continue;
    const key = `new:${ev.id}`;
    // a weekly meetup listed again is not news
    if (sent.keys[`title:${fold(ev.title)}`]) continue;
    if (followed.has(fold(ev.organizer))) { add(key, 'topluluk', 'Takip ettiğin topluluktan yeni etkinlik', ev); continue; }
    if (muted.has(groupOf(ev.category))) continue;
    const rare = ev.tags.includes('nadir') || ev.tags.includes('festival');
    if (ev.score.total >= settings.notify.threshold) add(key, 'yeni', 'Sana çok uygun yeni bir etkinlik', ev);
    else if (rare && ev.score.total >= settings.notify.threshold - 10) add(key, 'nadir', 'Nadir bir fırsat listelendi', ev);
    else if (ev.is_free && ev.tags.includes('kontenjan') && ev.score.total >= settings.notify.threshold - 10) {
      add(key, 'kontenjan', 'Kontenjanlı ücretsiz etkinlik', ev);
    }
  }
  return out;
}

/** Apply preferences: quiet hours, daily cap, merging. Returns {messages, keys, inbox}. */
export function plan(data, state, sent, now, site) {
  const settings = settingsOf(state);
  const nothing = { messages: [], keys: [], inbox: [] };
  if (isQuiet(now, settings.quiet)) return nothing; // left unlogged, so it goes out later
  const all = candidates(data, state, sent, now);
  const urgent = all.filter((c) => c.urgent);
  const news = settings.notify.instant ? all.filter((c) => !c.urgent) : [];
  const today = now.slice(0, 10);
  // a digest logs many keys with one timestamp: that is one message
  const usedToday = new Set(Object.entries(sent.keys).filter(([k, at]) => k.startsWith('new:') && at.startsWith(today)).map(([, at]) => at)).size;
  const room = Math.max(0, settings.notify.maxPerDay - usedToday);
  const opts = { now, site, state };
  const messages = urgent.map((c) => eventMessage(c.heading, c.ev, opts));
  const keys = urgent.map((c) => c.key);
  const inbox = urgent.map((c) => entry(c, now));

  if (news.length && room > 0) {
    if (news.length > 2) {
      const top = news.sort((a, b) => b.ev.score.total - a.ev.score.total);
      messages.push(listMessage(`${news.length} yeni etkinlik`, top.map((c) => c.ev), { ...opts, max: 5, note: news.length > 5 ? `En iyi 5'i aşağıda; tümü sitede.` : '' }));
      keys.push(...news.map((c) => c.key));
      inbox.push(...top.slice(0, 5).map((c) => entry(c, now)));
    } else {
      for (const c of news.slice(0, room)) {
        messages.push(eventMessage(c.heading, c.ev, opts));
        keys.push(c.key);
        inbox.push(entry(c, now));
      }
    }
  }
  keys.push(...inbox.filter((n) => n.id.startsWith('new:')).map((n) => `title:${fold(n.title)}`));
  return { messages, keys, inbox };
}

const entry = (c, now) => ({
  id: c.key, at: now, kind: c.kind, event: c.ev.id, title: c.ev.title,
  text: `${c.heading}. ${when(c.ev, now)}, ${c.ev.venue || 'mekân belirtilmemiş'}`,
});

export function remember(sent, keys, now) {
  for (const key of keys) sent.keys[key] = now;
  const cutoff = addDays(now.slice(0, 10), -120);
  for (const [key, at] of Object.entries(sent.keys)) if (at < cutoff) delete sent.keys[key];
  return sent;
}
