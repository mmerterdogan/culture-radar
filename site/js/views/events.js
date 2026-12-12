// Home, discovery and event detail.
import {
  rank, mixPicks, specialList, SPECIAL_LISTS, onDays, weekendRange, addDays, dayKey, istNow, nextSession, similar,
  guideFor, settingsOf, groupOf, fold, isOn, attendedCounts, weekday,
} from '../scoring.js';
import { state } from '../store.js';
import {
  esc, url, link, list, row, card, section, whenText, priceText, placeText, chips, favButton,
  niceDay, MONTHS_LONG, SIDE, trust, STATUS,
} from '../ui.js';

const DISTRICTS = {
  'Adalar': [40.875, 29.092], 'Ataşehir': [40.983, 29.127], 'Bakırköy': [40.978, 28.872], 'Beşiktaş': [41.055, 29.017],
  'Beykoz': [41.123, 29.101], 'Beyoğlu': [41.034, 28.977], 'Esenler': [41.042, 28.876], 'Eyüpsultan': [41.069, 28.934],
  'Fatih': [41.015, 28.949], 'Gaziosmanpaşa': [41.066, 28.913], 'Kadıköy': [40.987, 29.035], 'Kağıthane': [41.081, 28.973],
  'Kartal': [40.891, 29.186], 'Maltepe': [40.935, 29.155], 'Pendik': [40.877, 29.235], 'Sarıyer': [41.140, 29.040],
  'Şişli': [41.060, 28.987], 'Ümraniye': [41.016, 29.124], 'Üsküdar': [41.026, 29.016], 'Zeytinburnu': [40.994, 28.904],
};

/* ---------- home ---------- */
export function home({ events, cats, data }) {
  const now = istNow();
  const today = now.slice(0, 10);
  const settings = settingsOf(state);
  const ranked = rank(events, cats, state, now);
  if (!ranked.length) return '<p class="empty">Şu an gösterilecek etkinlik yok. Tarama durumunu Ayarlar sayfasından kontrol et.</p>';
  const week = ranked.filter((e) => !e.ongoing && onDays(e, today, addDays(today, 7), now));
  const picks = mixPicks(week, 7, settings);
  const [lead, ...rest] = picks.length ? picks : ranked;
  const [sat, sun] = weekendRange(today);
  const pick = (from, to, n) => mixPicks(ranked.filter((e) => !e.ongoing && onDays(e, from, to, now)), n, settings, 2);
  const more = (q, text) => `<a href="#/kesfet?${q}">${text}</a>`;
  const warn = (data.warnings ?? []).map((w) => `<p class="warn">${esc(w)}</p>`).join('');

  const leadHtml = `<div class="lead"><div>
      <p class="note">Bu haftanın sana göre ilk sırası, ${lead.score.total}/100</p>
      <h1><a href="#/e/${esc(lead.id)}">${esc(lead.title)}</a></h1>
      <p class="why">${esc(lead.score.reasons.filter((r) => !r.startsWith(`${cats[lead.category].label}:`)).slice(0, 3).join('. '))}.</p>
      <p class="meta">${esc(whenText(lead))}. ${esc(placeText(lead))}. ${esc(priceText(lead))}</p>
      <div class="actions"><a class="btn primary" href="#/e/${esc(lead.id)}">Ayrıntılar</a>${link(lead.ticket_url, 'Bilet ya da kayıt', 'btn')}${favButton(lead)}</div>
    </div><figure>${url(lead.image) ? `<img alt="" src="${url(lead.image)}">` : ''}</figure></div>`;

  const fresh = ranked.filter((e) => e.first_seen >= addDays(today, -3) && e.first_seen > data.first_run && !e.ongoing).slice(0, 6);
  const month = today.slice(0, 7);
  const communities = (data.communities ?? []).slice().sort((a, b) => (b.added_at ?? '').localeCompare(a.added_at ?? '')).slice(0, 4);

  return warn + leadHtml
    + section('Bu haftanın öne çıkanları', list(rest, cats), more('tarih=hafta', 'Haftanın tümü'))
    + section('Bugün', list(pick(today, today, 5), cats, {}, 'Bugün için kayıtlı etkinlik kalmadı.'), more('tarih=bugun', 'Bugünün tümü'))
    + section('Bu hafta sonu', list(pick(sat, sun, 6), cats), more('tarih=haftasonu', 'Hafta sonunun tümü'))
    + section('Kaçırma', list(specialList('kacirma', ranked, cats, state, 5, now), cats))
    + section('İlk kez deneyebileceklerin', list(specialList('ilk', ranked, cats, state, 5, now), cats))
    + section('Ücretsiz ve nitelikli', list(specialList('ucretsiz', ranked, cats, state, 5, now), cats), more('ucretsiz=1', 'Ücretsizlerin tümü'))
    + section('Yeni eklenenler', list(fresh, cats, {}, 'Son üç günde yeni ilan yok.'))
    + section('Topluluklar', communities.length
      ? `<ul class="list">${communities.map((c) => `<li class="row g-sosyal"><div class="stub"><strong>${esc(c.name.slice(0, 1))}</strong></div><div class="body"><h3><a href="#/topluluklar?id=${esc(c.id)}">${esc(c.name)}</a></h3><p class="meta">${esc(c.purpose)}</p></div></li>`).join('')}</ul>`
      : '<p class="empty">Topluluk veritabanı henüz boş.</p>', '<a href="#/topluluklar">Tüm topluluklar</a>')
    + section(`${MONTHS_LONG[Number(month.slice(5)) - 1]} planın`, '<p>Ayın haftalarına dağıtılmış bir öneri planı ve katıldıklarının özeti.</p><p><a class="btn" href="#/gelisim">Planımı aç</a></p>');
}

/* ---------- discovery ---------- */
const FILTERS = ['q', 'kat', 'tarih', 'bas', 'bit', 'ilce', 'yaka', 'fiyat', 'puan', 'sosyal', 'dil', 'liste', 'ucretsiz', 'online', 'baslangic', 'denenmemis', 'tek', 'favori', 'gorunum', 'ay', 'gun'];

function dateRange(p, today) {
  switch (p.tarih) {
    case 'bugun': return [today, today];
    case 'yarin': return [addDays(today, 1), addDays(today, 1)];
    case 'hafta': return [today, addDays(today, 7)];
    case 'haftasonu': return weekendRange(today);
    case 'ay': return [today, addDays(today, 30)];
    case 'aralik': return [p.bas || today, p.bit || '2100-01-01'];
    default: return null;
  }
}

export function filterEvents(ranked, p, cats, now = istNow()) {
  const today = now.slice(0, 10);
  const range = dateRange(p, today);
  const counts = attendedCounts(state);
  const words = fold(p.q).split(' ').filter(Boolean);
  let out = p.liste ? specialList(p.liste, ranked, cats, state, 100, now) : ranked;
  out = out.filter((e) => {
    if (words.length && !words.every((w) => fold(`${e.title} ${e.venue} ${e.organizer} ${e.description}`).includes(w))) return false;
    if (p.kat && e.category !== p.kat && groupOf(e.category) !== p.kat) return false;
    if (range && !onDays(e, range[0], range[1], now)) return false;
    if (p.ilce && e.district !== p.ilce) return false;
    if (p.yaka && e.side !== p.yaka) return false;
    if (p.ucretsiz && !e.is_free) return false;
    if (p.fiyat && !(e.is_free || (e.price_min != null && e.price_min <= Number(p.fiyat)))) return false;
    if (p.online && !e.online) return false;
    if (p.puan && e.subs.culture * 100 < Number(p.puan)) return false;
    if (p.sosyal && e.subs.social * 100 < Number(p.sosyal)) return false;
    if (p.dil && e.language !== p.dil) return false;
    if (p.baslangic && !e.tags.includes('baslangic')) return false;
    if (p.tek && !e.tags.includes('tek_basina')) return false;
    if (p.denenmemis && counts[e.category]) return false;
    if (p.favori && !isOn(state, 'favorites', e.id)) return false;
    return true;
  });
  return out;
}

const option = (value, label, current) => `<option value="${esc(value)}"${String(current ?? '') === String(value) ? ' selected' : ''}>${esc(label)}</option>`;
const select = (name, label, options, p) =>
  `<label>${label}<select name="${name}">${options.map(([v, t]) => option(v, t, p[name])).join('')}</select></label>`;
const checkbox = (name, label, p) => `<label class="check"><input type="checkbox" name="${name}"${p[name] ? ' checked' : ''}>${label}</label>`;

export function hashFor(p) {
  const q = new URLSearchParams(FILTERS.filter((k) => p[k]).map((k) => [k, p[k]])).toString();
  return `#/kesfet${q ? `?${q}` : ''}`;
}

export function discover({ events, cats, data, params }) {
  const p = params;
  const all = rank(events, cats, state);
  const found = filterEvents(all, p, cats);
  const catOptions = [['', 'Tümü'], ...Object.entries(data.groups).map(([g, n]) => [g, n]),
    ...Object.entries(cats).filter(([id]) => id !== 'diger').map(([id, c]) => [id, `· ${c.label}`])];
  const districts = [...new Set(all.map((e) => e.district).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
  const view = p.gorunum || 'liste';
  const limit = Number(p.n) || 40;

  const form = `<form class="filters" id="filters">
    <div class="fields">
      <label>Ara<input name="q" type="search" value="${esc(p.q)}" placeholder="eser, sanatçı, mekân"></label>
      ${select('kat', 'Kategori', catOptions, p)}
      ${select('tarih', 'Tarih', [['', 'Tümü'], ['bugun', 'Bugün'], ['yarin', 'Yarın'], ['hafta', '7 gün'], ['haftasonu', 'Hafta sonu'], ['ay', '30 gün'], ['aralik', 'Aralık seç']], p)}
      ${p.tarih === 'aralik' ? `<label>Başlangıç<input type="date" name="bas" value="${esc(p.bas)}"></label><label>Bitiş<input type="date" name="bit" value="${esc(p.bit)}"></label>` : ''}
      ${select('liste', 'Özel liste', [['', 'Yok'], ...SPECIAL_LISTS.map(([id, name]) => [id, name])], p)}
      ${select('ilce', 'İlçe', [['', 'Tümü'], ...districts.map((d) => [d, d])], p)}
      ${select('yaka', 'Yaka', [['', 'Fark etmez'], ['avrupa', 'Avrupa'], ['anadolu', 'Anadolu']], p)}
      ${select('fiyat', 'En fazla fiyat', [['', 'Sınır yok'], ['250', '250 TL'], ['500', '500 TL'], ['1000', '1000 TL']], p)}
      ${select('puan', 'Kültür puanı', [['', 'Fark etmez'], ['70', '70 ve üstü'], ['85', '85 ve üstü']], p)}
      ${select('sosyal', 'Sosyalleşme', [['', 'Fark etmez'], ['50', 'Sohbet imkânı'], ['75', 'Tanışma odaklı']], p)}
      ${select('dil', 'Dil', [['', 'Fark etmez'], ['tr', 'Türkçe'], ['en', 'İngilizce']], p)}
    </div>
    <div class="checks">
      ${checkbox('ucretsiz', 'Ücretsiz', p)}${checkbox('online', 'Çevrimiçi', p)}${checkbox('baslangic', 'Yeni başlayana uygun', p)}
      ${checkbox('tek', 'Tek başına gidilir', p)}${checkbox('denenmemis', 'Henüz denemediğim alanlar', p)}${checkbox('favori', 'Favorilerim', p)}
    </div>
  </form>`;

  const views = `<div class="views" role="group" aria-label="Görünüm">
    ${[['liste', 'Liste'], ['kart', 'Kartlar'], ['takvim', 'Takvim'], ['harita', 'Harita']].map(([id, name]) => `<a class="btn${view === id ? ' primary' : ''}" href="${esc(hashFor({ ...p, gorunum: id }))}"${view === id ? ' aria-current="true"' : ''}>${name}</a>`).join('')}
    <span class="note">${found.length} etkinlik</span> <a href="#/kesfet">Filtreleri temizle</a></div>`;

  let body;
  if (!found.length) body = '<p class="empty">Bu filtrelerle etkinlik bulunamadı. Tarih aralığını genişletmeyi ya da bir filtreyi kaldırmayı dene.</p>';
  else if (view === 'takvim') body = calendar(found, p);
  else if (view === 'harita') body = mapView(found);
  else {
    body = view === 'kart' ? `<ul class="grid">${found.slice(0, limit).map((e) => card(e, cats)).join('')}</ul>` : list(found.slice(0, limit), cats);
    if (found.length > limit) body += `<p class="actions"><button data-act="more" data-id="${limit + 40}">Daha fazla göster</button></p>`;
  }
  return `<h1>Keşfet</h1>${form}${views}${body}`;
}

function calendar(found, p) {
  const today = dayKey();
  const month = /^\d{4}-\d\d$/.test(p.ay) ? p.ay : today.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const shift = (n) => new Date(Date.UTC(y, m - 1 + n, 15)).toISOString().slice(0, 7);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dated = found.filter((e) => !e.ongoing);
  const on = (day) => dated.filter((e) => e.sessions.some((s) => s.start.slice(0, 10) === day));
  const cells = Array.from({ length: weekday(`${month}-01`) }, () => '<div class="day out"></div>');
  for (let d = 1; d <= days; d += 1) {
    const day = `${month}-${String(d).padStart(2, '0')}`;
    const items = day >= today ? on(day) : [];
    cells.push(`<a class="day" href="${esc(hashFor({ ...p, gorunum: 'takvim', ay: month, gun: day }))}"${p.gun === day ? ' aria-current="date"' : ''}><b>${d}</b>${items.slice(0, 2).map((e) => `<span>${esc(e.title)}</span>`).join('')}${items.length > 2 ? `<span>+${items.length - 2}</span>` : ''}${items.length && items.length <= 2 ? '' : ''}</a>`);
  }
  const picked = p.gun ? on(p.gun) : [];
  return `<div class="views"><a class="btn" href="${esc(hashFor({ ...p, ay: shift(-1), gun: '' }))}">Önceki ay</a><h2>${MONTHS_LONG[m - 1]} ${y}</h2><a class="btn" href="${esc(hashFor({ ...p, ay: shift(1), gun: '' }))}">Sonraki ay</a></div>
    <div class="calendar">${['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map((d) => `<div class="dow">${d}</div>`).join('')}${cells.join('')}</div>
    <p class="note">Süren sergiler takvimde gösterilmez; liste görünümünde yer alır.</p>
    ${p.gun ? section(niceDay(p.gun), list(picked, window.CR.cats)) : ''}`;
}

const mapView = (found) => {
  const missing = found.filter((e) => !DISTRICTS[e.district]).length;
  return `<div id="map" aria-label="İlçelere göre etkinlik haritası"></div>
    <p class="note">İşaretler ilçe merkezini gösterir, tam adresi değil. ${missing} etkinliğin ilçesi bilinmiyor ya da çevrimiçi.</p>`;
};

let leaflet;
function loadLeaflet() {
  leaflet ??= new Promise((resolve, reject) => {
    const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', integrity: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=', crossOrigin: '' });
    const js = Object.assign(document.createElement('script'), { src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', integrity: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=', crossOrigin: '' });
    js.onload = () => resolve(window.L);
    js.onerror = () => { leaflet = null; reject(new Error('harita yüklenemedi')); };
    document.head.append(css, js);
  });
  return leaflet;
}

export async function drawMap(ctx) {
  const el = document.getElementById('map');
  if (!el) return;
  const found = filterEvents(rank(ctx.events, ctx.cats, state), ctx.params, ctx.cats);
  try {
    const L = await loadLeaflet();
    if (!el.isConnected) return;
    const map = L.map(el).setView([41.03, 29.0], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenStreetMap', referrerPolicy: 'origin' }).addTo(map);
    const by = {};
    for (const e of found) if (DISTRICTS[e.district]) (by[e.district] ??= []).push(e);
    for (const [district, items] of Object.entries(by)) {
      const html = `<strong>${esc(district)}: ${items.length} etkinlik</strong><br>${items.slice(0, 8).map((e) => `<a href="#/e/${esc(e.id)}">${esc(e.title)}</a>`).join('<br>')}<br><a href="${esc(hashFor({ ...ctx.params, ilce: district, gorunum: '' }))}">Listede gör</a>`;
      L.circleMarker(DISTRICTS[district], { radius: 9 + Math.sqrt(items.length) * 2, color: '#b0306a', fillOpacity: 0.55 }).addTo(map).bindPopup(html);
    }
  } catch (error) {
    el.textContent = `Harita açılamadı (${error.message}). Liste görünümünü kullanabilirsin.`;
  }
}

/* ---------- detail ---------- */
export function detail({ events, cats, data, id, params }) {
  const ranked = rank(events, cats, state);
  const raw = events.find((e) => e.id === id);
  if (!raw) return '<h1>Etkinlik bulunamadı</h1><p>Tarihi geçmiş ya da listeden kaldırılmış olabilir. <a href="#/kesfet">Güncel etkinliklere bak.</a></p>';
  const ev = ranked.find((e) => e.id === id) ?? { ...raw, score: window.CR.scoreOne(raw) };
  const guide = guideFor(ev, data.guides);
  const past = !nextSession(ev);
  const conflicts = (ev.conflicts ?? []).map((c) => `<p class="warn">Kaynaklar ${esc(c.alan)} konusunda uyuşmuyor: ${esc(c.degerler.join(' / '))}. Gitmeden resmî sayfadan doğrula.</p>`).join('');
  const sessions = ev.sessions.slice(0, 8).map((s) => `<li>${esc(whenText(ev, s))}${s.venue && s.venue !== ev.venue ? `, ${esc(s.venue)}` : ''}${s.status ? ` (${esc(STATUS[s.status] ?? s.status)})` : ''}</li>`).join('');
  const fact = (name, value) => (value ? `<dt>${name}</dt><dd>${value}</dd>` : '');
  const attended = isOn(state, 'attended', ev.id);
  const reminder = isOn(state, 'reminders', ev.id);
  const hidden = isOn(state, 'hidden', ev.id);
  const related = (data.communities ?? []).filter((c) => (c.categories ?? []).some((k) => k === ev.category || k === groupOf(ev.category))).slice(0, 4);
  const toggle = (kind, on, off, yes) => `<button data-act="${kind}" data-id="${esc(ev.id)}" aria-pressed="${on}">${on ? yes : off}</button>`;

  return `${past ? '<p class="warn">Bu etkinliğin tarihi geçmiş.</p>' : ''}
  ${ev.status ? `<p class="warn">${esc(STATUS[ev.status] ?? ev.status)}</p>` : ''}${conflicts}
  <h1>${esc(ev.title)}</h1>
  <div class="detail"><div>
    ${url(ev.image) ? `<img class="cover" alt="" src="${url(ev.image)}">` : ''}
    <div class="actions">
      ${link(ev.ticket_url || ev.url, ev.ticket_url ? 'Bilet ya da kayıt sayfası' : 'Resmî sayfa', 'btn primary')}
      ${toggle('favorites', isOn(state, 'favorites', ev.id), 'Favorilere ekle', 'Favorilerde')}
      ${toggle('reminders', reminder, 'Hatırlat', 'Hatırlatılacak')}
      <button data-act="ics" data-id="${esc(ev.id)}">Takvime ekle</button>
      ${toggle('attended', attended, 'Katıldım', 'Katıldım olarak işaretli')}
      ${toggle('hidden', hidden, 'İlgilenmiyorum', 'Gizlendi, geri al')}
    </div>
    ${ev.description ? `<p>${esc(ev.description)}</p>` : '<p class="note">Kaynak bu etkinlik için açıklama vermemiş.</p>'}
    <dl class="facts">
      ${fact('Zaman', `<ul class="chips">${sessions}</ul>`)}
      ${fact('Mekân', `${esc(ev.venue || 'Belirtilmemiş')}${ev.address ? `<br>${esc(ev.address)}` : ''}`)}
      ${fact('İlçe', ev.district ? esc(`${ev.district} (${SIDE[ev.side] ?? ''} yakası)`) : ev.online ? 'Çevrimiçi' : 'Bilinmiyor')}
      ${fact('Ulaşım', esc(ev.transit))}
      ${fact('Harita', link(ev.map, 'Haritada aç'))}
      ${fact('Fiyat', esc(priceText(ev)))}
      ${fact('Düzenleyen', esc(ev.organizer))}
      ${fact('Kayıt', ev.registration ? 'Ön kayıt gerekiyor' : '')}
      ${fact('Süre', ev.duration_min ? `${ev.duration_min} dakika` : '')}
      ${fact('Dil', ev.language === 'tr' ? 'Türkçe' : ev.language === 'en' ? 'İngilizce' : esc(ev.language))}
      ${fact('Yaş sınırı', esc(ev.age_limit))}
    </dl>
    ${guide ? `<section id="rehber" class="guide" data-guide="${esc(guide.slug)}"><p class="note">Rehber yükleniyor…</p></section>` : ''}
    ${guidePrompt(ev, guide)}
  </div><aside>
    <div class="panel"><h2>Neden öneriyorum?</h2>
      <p class="score">${ev.score.total}<small>/100</small></p>
      <ul>${ev.score.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
      <ul class="bars">${ev.score.parts.map((part) => `<li><span>${esc(part.label)}</span><span>${part.points}/${part.max}</span><meter min="0" max="${part.max || 1}" value="${part.points}"></meter></li>`).join('')}</ul>
      <p class="note">Puan, açık kurallardan ve senin ağırlıklarından hesaplanır. <a href="#/ayarlar">Ağırlıkları değiştir</a>.</p>
    </div>
    <div class="panel"><h2>${esc(trust(ev.confidence))}</h2>
      <ul>${ev.sources.map((s) => `<li>${link(s.url, s.name)}<br><span class="note">son kontrol ${esc(niceDay(s.verified))} ${esc(s.verified.slice(11, 16))}</span></li>`).join('')}</ul>
    </div>
    ${related.length ? `<div class="panel"><h2>İlgili topluluklar</h2><ul>${related.map((c) => `<li><a href="#/topluluklar?id=${esc(c.id)}">${esc(c.name)}</a></li>`).join('')}</ul></div>` : ''}
  </aside></div>
  <div id="benzer">${section('Benzer etkinlikler', list(similar(ev, ranked), cats, { reason: false }))}</div>`;
}

function guidePrompt(ev, guide) {
  if (guide?.scope === 'eser') return '';
  const text = `"${ev.title}" etkinliğine gideceğim (${ev.venue || 'mekân belirsiz'}, ${whenText(ev)}). Türkçe bir ön hazırlık rehberi yaz: 2 dakikalık özet, 10 dakikalık hazırlık, derinlemesine bölüm; spoiler'ları ayrı başlıkta ver; terimleri açıkla; izlenebilecek film, okunabilecek kitap öner; görgü kurallarını ekle. Güvenilir kaynak bağlantısı ver, emin olmadığın bilgiyi uydurma, bu etkinliğe özel bilgiyle genel bilgiyi ayır. Resmî sayfa: ${ev.url}`;
  return `<details class="panel"><summary>Bu etkinliğe özel rehber iste</summary>
    <p class="note">Aşağıdaki metni kopyalayıp claude.ai'ye yapıştır.</p>
    <textarea id="prompt" rows="6" readonly>${esc(text)}</textarea>
    <p><button data-act="copy" data-id="prompt">Metni kopyala</button></p></details>`;
}

export function renderGuide(g) {
  const paras = (v) => (Array.isArray(v) ? v : [v]).filter(Boolean).map((t) => `<p>${esc(t)}</p>`).join('');
  const blocks = (v) => (v ?? []).map((b) => `<h3>${esc(b.h)}</h3>${paras(b.p)}`).join('');
  const listOf = (v, render) => (v?.length ? `<ul>${v.map((x) => `<li>${render(x)}</li>`).join('')}</ul>` : '');
  const fold_ = (title, body, open) => (body ? `<details${open ? ' open' : ''}><summary>${title}</summary>${body}</details>` : '');
  return `<h2>Hazırlık rehberi: ${esc(g.title)}</h2>
    <p class="note">${g.scope === 'eser' ? 'Bu esere özel rehber.' : 'Türün geneline dair rehber; bu etkinliğe özel bilgi içermez.'} Yapay zekâ yardımıyla hazırlandı, ${esc(g.generated_at)}.</p>
    ${fold_('2 dakikada', paras(g.quick), true)}
    ${fold_('10 dakikada', blocks(g.medium))}
    ${fold_('Derinlemesine', blocks(g.deep))}
    ${fold_('Sürprizi bozan bilgiler (spoiler)', paras(g.spoilers))}
    ${fold_('Terimler', listOf(g.terms, ([t, d]) => `<strong>${esc(t)}</strong>: ${esc(d)}`))}
    ${fold_('Görgü kuralları', listOf(g.etiquette, esc))}
    ${fold_('Okuma ve izleme önerileri', listOf(g.suggestions, ([t, n]) => `<strong>${esc(t)}</strong>: ${esc(n)}`))}
    ${fold_('Kaynaklar', listOf(g.sources, (s) => link(s.url, s.title)))}`;
}
