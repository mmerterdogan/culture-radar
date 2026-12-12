// Telegram message and button building. HTML parse mode: every source string is escaped.
import { nextSession, dayKey, addDays, isOn } from '../site/js/scoring.js';

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DAYS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
export const niceDay = (day) => {
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${DAYS[d.getUTCDay()]}`;
};

export function when(ev, now) {
  const s = nextSession(ev, now) ?? ev.sessions.at(-1);
  const today = now.slice(0, 10);
  const day = s.start.slice(0, 10);
  if (s.end && s.end.slice(0, 10) !== day) return day <= today ? `${niceDay(s.end)} tarihine kadar` : `${niceDay(day)} – ${niceDay(s.end)}`;
  const label = day === today ? 'Bugün' : day === addDays(today, 1) ? 'Yarın' : niceDay(day);
  return s.date_only ? label : `${label} ${s.start.slice(11, 16)}`;
}

const price = (ev) => (ev.is_free ? 'Ücretsiz' : ev.price_min != null ? `${Math.round(ev.price_min)} TL` : '');
export const line = (ev, now) => [when(ev, now), [ev.venue, ev.district].filter(Boolean).join(', ') || (ev.online ? 'Çevrimiçi' : ''), price(ev)].filter(Boolean).join(' · ');

export const detailUrl = (site, ev, query = '') => `${site}#/e/${ev.id}${query}`;
const httpUrl = (u) => /^https?:\/\//i.test(u ?? '');

/** Numbered list of up to 8 events, one button row each. */
export function listMessage(title, events, { now, site, state, empty = 'Şu an uygun etkinlik yok.', max = 8, note = '' }) {
  const shown = events.slice(0, max);
  if (!shown.length) return { text: `<b>${esc(title)}</b>\n\n${esc(empty)}`, keyboard: [] };
  const body = shown.map((ev, i) => `<b>${i + 1}. ${esc(ev.title)}</b>  ${ev.score.total}/100\n${esc(line(ev, now))}${ev.score.reasons[0] ? `\n<i>${esc(ev.score.reasons[0])}</i>` : ''}`).join('\n\n');
  const keyboard = shown.map((ev, i) => [
    { text: `${i + 1} Detay`, url: detailUrl(site, ev) },
    { text: isOn(state, 'favorites', ev.id) ? '✓ Favori' : '⭐ Favori', callback_data: `f:${ev.id}` },
    { text: isOn(state, 'reminders', ev.id) ? '✓ Hatırlat' : '🔔 Hatırlat', callback_data: `r:${ev.id}` },
    { text: '✕ İlgilenmiyorum', callback_data: `h:${ev.id}` },
  ]);
  return { text: `<b>${esc(title)}</b>${note ? `\n${esc(note)}` : ''}\n\n${body}`, keyboard };
}

/** One event with the full button set and the reasons behind it. */
export function eventMessage(heading, ev, { now, site, state }) {
  const ticket = ev.ticket_url || ev.url;
  const keyboard = [
    [{ text: 'Detay', url: detailUrl(site, ev) }, ...(httpUrl(ticket) ? [{ text: ev.ticket_url ? 'Bilet al' : 'Resmî sayfa', url: ticket }] : [])],
    [{ text: 'Rehber', url: detailUrl(site, ev, '?rehber=1') }, { text: 'Benzerleri göster', url: detailUrl(site, ev, '?benzer=1') }],
    [
      { text: isOn(state, 'favorites', ev.id) ? '✓ Favori' : '⭐ Favorilere ekle', callback_data: `f:${ev.id}` },
      { text: isOn(state, 'reminders', ev.id) ? '✓ Hatırlat' : '🔔 Hatırlat', callback_data: `r:${ev.id}` },
      { text: '✕ İlgilenmiyorum', callback_data: `h:${ev.id}` },
    ],
  ];
  const why = ev.score.reasons.slice(0, 3).map((r) => `• ${esc(r)}`).join('\n');
  return { text: `${esc(heading)}\n\n<b>${esc(ev.title)}</b>  ${ev.score.total}/100\n${esc(line(ev, now))}\n\n${why}`, keyboard };
}

/** Telegram rejects messages over 4096 characters. */
export function split(message, limit = 3800) {
  if (message.text.length <= limit) return [message];
  const parts = [];
  let current = '';
  for (const block of message.text.split('\n\n')) {
    if (current && current.length + block.length + 2 > limit) { parts.push(current); current = ''; }
    current = current ? `${current}\n\n${block}` : block;
  }
  parts.push(current);
  return parts.map((text, i) => ({ text, keyboard: i === parts.length - 1 ? message.keyboard : [] }));
}

export const weekOf = (now = dayKey()) => {
  const d = new Date(`${now.slice(0, 10)}T12:00:00Z`);
  return addDays(now.slice(0, 10), -((d.getUTCDay() + 6) % 7));
};
