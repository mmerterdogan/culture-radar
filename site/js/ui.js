// Shared rendering helpers. Every string coming from a source site goes through esc()/url().
import { groupOf, isOn, nextSession, dayKey, addDays } from './scoring.js';
import { state } from './store.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const url = (s) => (/^https?:\/\//i.test(String(s ?? '')) ? esc(s) : '');
export const link = (href, text, cls = '') => (url(href)
  ? `<a ${cls && `class="${cls}"`} href="${url(href)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : '');

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
export const MONTHS_LONG = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DAYS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
export const dayParts = (day) => {
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  return { d: d.getUTCDate(), m: MONTHS[d.getUTCMonth()], long: MONTHS_LONG[d.getUTCMonth()], w: DAYS[d.getUTCDay()] };
};
export const niceDay = (day) => {
  const p = dayParts(day);
  return `${p.d} ${p.long} ${p.w}`;
};

export function whenText(ev, session = nextSession(ev) ?? ev.sessions.at(-1)) {
  if (session.end && session.end.slice(0, 10) !== session.start.slice(0, 10)) {
    const started = session.start.slice(0, 10) <= dayKey();
    return started ? `${niceDay(session.end)} tarihine kadar` : `${niceDay(session.start)} – ${niceDay(session.end)}`;
  }
  const day = session.start.slice(0, 10);
  const label = day === dayKey() ? 'Bugün' : day === addDays(dayKey(), 1) ? 'Yarın' : niceDay(day);
  return session.date_only ? label : `${label}, ${session.start.slice(11, 16)}`;
}

export function priceText(ev) {
  if (ev.is_free) return 'Ücretsiz';
  if (ev.price_min == null) return 'Fiyat belirtilmemiş';
  const max = ev.price_max && ev.price_max > ev.price_min ? `–${Math.round(ev.price_max)}` : '';
  return `${Math.round(ev.price_min)}${max} TL${max ? '' : '’den'}`;
}

export const STATUS = { iptal: 'İptal edildi', ertelendi: 'Ertelendi', tukendi: 'Tükendi' };
export const SIDE = { avrupa: 'Avrupa', anadolu: 'Anadolu', online: 'Çevrimiçi' };
export const trust = (c) => (c >= 0.75 ? 'Bilgi güveni yüksek' : c >= 0.5 ? 'Bilgi güveni orta' : 'Bilgi güveni düşük');

export const placeText = (ev) => [ev.venue, ev.district].filter(Boolean).join(', ') || (ev.online ? 'Çevrimiçi' : 'Mekân belirtilmemiş');

export function chips(ev, cats) {
  const out = [`<li>${esc(cats[ev.category]?.label ?? 'Diğer')}</li>`, `<li>${esc(priceText(ev))}</li>`];
  if (ev.status) out.push(`<li class="hot">${esc(STATUS[ev.status] ?? ev.status)}</li>`);
  if (ev.missing) out.push('<li class="hot">Kaynaktan kaldırılmış</li>');
  if (ev.changes?.some((c) => c.type === 'tarih')) out.push('<li class="hot">Tarih değişti</li>');
  if (ev.tags.includes('nadir')) out.push('<li>Nadir</li>');
  return `<ul class="chips">${out.join('')}</ul>`;
}

export function stub(ev) {
  const s = nextSession(ev) ?? ev.sessions.at(-1);
  const running = s.end && s.end.slice(0, 10) !== s.start.slice(0, 10) && s.start.slice(0, 10) <= dayKey();
  const p = dayParts(running ? s.end : s.start);
  return `<div class="stub">${running ? '<small>son</small>' : ''}<strong>${p.d}</strong><small>${p.m}</small><small>${running ? '' : p.w}</small></div>`;
}

export const favButton = (ev) => {
  const on = isOn(state, 'favorites', ev.id);
  return `<button class="fav" data-act="favorites" data-id="${esc(ev.id)}" aria-pressed="${on}" aria-label="${on ? 'Favorilerden çıkar' : 'Favorilere ekle'}" title="Favori">${on ? '♥' : '♡'}</button>`;
};

export function row(ev, cats, { reason = true, label = '' } = {}) {
  return `<li class="row g-${groupOf(ev.category)}">${stub(ev)}<div class="body">
    ${label ? `<p class="note">${esc(label)}</p>` : ''}
    <h3><a href="#/e/${esc(ev.id)}">${esc(ev.title)}</a></h3>
    <p class="meta">${esc(whenText(ev))}. ${esc(placeText(ev))}</p>
    ${reason && ev.score.reasons[0] ? `<p class="reason">${esc(ev.score.reasons[0])}</p>` : ''}
    ${chips(ev, cats)}</div>
    <div class="side"><span class="score" title="Sana uygunluk puanı">${ev.score.total}<small>/100</small></span>${favButton(ev)}</div></li>`;
}

export function card(ev, cats) {
  return `<li class="card g-${groupOf(ev.category)}">${url(ev.image) ? `<img loading="lazy" alt="" src="${url(ev.image)}">` : ''}<div class="body">
    <h3><a href="#/e/${esc(ev.id)}">${esc(ev.title)}</a></h3><p class="meta">${esc(whenText(ev))}<br>${esc(placeText(ev))}</p>${chips(ev, cats)}</div>
    <div class="side"><span class="score">${ev.score.total}<small>/100</small></span>${favButton(ev)}</div></li>`;
}

export const list = (events, cats, opts, empty = 'Bu başlık altında şu an uygun etkinlik yok.') =>
  (events.length ? `<ul class="list">${events.map((e) => row(e, cats, opts)).join('')}</ul>` : `<p class="empty">${esc(empty)}</p>`);

export const section = (title, body, more = '') =>
  `<section><div class="section-head"><h2>${esc(title)}</h2>${more}</div>${body}</section>`;

/* ---------- calendar export ---------- */
const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
const icsDay = (iso) => iso.slice(0, 10).replace(/-/g, '');
export function icsFile(ev) {
  const s = nextSession(ev) ?? ev.sessions[0];
  const text = (v) => String(v ?? '').replace(/([\\;,])/g, '\\$1').replace(/\n/g, ' ');
  const when = s.date_only || s.end
    ? [`DTSTART;VALUE=DATE:${icsDay(s.start > dayKey() ? s.start : dayKey())}`]
    : [`DTSTART:${stamp(s.start)}`, `DTEND:${stamp(new Date(Date.parse(s.start) + (ev.duration_min || 120) * 60e3).toISOString())}`];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//culture-radar//TR', 'BEGIN:VEVENT', `UID:${ev.id}@culture-radar`,
    `DTSTAMP:${stamp(new Date().toISOString())}`, ...when, `SUMMARY:${text(ev.title)}`, `LOCATION:${text(placeText(ev))}`,
    `URL:${text(ev.url)}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
