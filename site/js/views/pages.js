// Communities, monthly plan and growth, notification centre, settings.
import {
  rank, monthPlan, monthSummary, settingsOf, marks, isOn, dayKey, addDays, onDays, istNow, CRITERIA,
  DEFAULT_SETTINGS, groupOf,
} from '../scoring.js';
import { state, syncInfo, syncStatus } from '../store.js';
import { esc, link, list, row, section, niceDay, MONTHS_LONG } from '../ui.js';

const yesNo = (v) => (v === true ? 'Evet' : v === false ? 'Hayır' : 'Bilinmiyor');

export function communities({ events, cats, data, params }) {
  const all = data.communities ?? [];
  const ranked = rank(events, cats, state);
  const groups = [...new Set(all.flatMap((c) => c.categories ?? []).map(groupOf))];
  const chosen = all.filter((c) => (!params.id || c.id === params.id)
    && (!params.tur || c.kind === params.tur)
    && (!params.alan || (c.categories ?? []).some((k) => groupOf(k) === params.alan)));
  const names = (c) => new Set([c.name, ...(c.organizers ?? [])].map((s) => s.toLocaleLowerCase('tr')));
  const meetups = (c) => {
    const set = names(c);
    return ranked.filter((e) => set.has((e.organizer ?? '').toLocaleLowerCase('tr'))).slice(0, 3);
  };
  const card = (c) => {
    const upcoming = meetups(c);
    const fact = (name, value) => (value ? `<dt>${name}</dt><dd>${esc(value)}</dd>` : '');
    return `<article class="panel"><h2>${esc(c.name)}</h2>
      <p>${esc(c.purpose)}</p>
      <ul class="chips"><li>${c.kind === 'aktif' ? 'Aktif katılım' : 'Takip / bilgilenme'}</li>${(c.categories ?? []).map((k) => `<li>${esc(cats[k]?.label ?? data.groups[k] ?? k)}</li>`).join('')}${c.verified ? '' : '<li class="hot">Doğrulanmadı</li>'}</ul>
      <dl class="facts">
        ${fact('Katılım', c.membership)}${fact('Ücret', c.fee)}${fact('Sıklık', c.frequency)}${fact('Yer', c.location)}${fact('Dil', c.language)}
        ${fact('Yeni üyeye açık', yesNo(c.open_to_new))}${fact('Başlangıca uygun', yesNo(c.beginner))}
        ${fact('Uzun vadeli bağ', c.long_term)}${fact('Son doğrulanan faaliyet', c.last_activity ? niceDay(c.last_activity) : 'Bilinmiyor')}
        ${fact('İletişim', c.contact)}
      </dl>
      <p>${(c.links ?? []).map((l) => link(l.url, l.label)).join(' &nbsp; ')}</p>
      ${upcoming.length ? `<h3>Yaklaşan buluşmalar</h3><ul class="list">${upcoming.map((e) => row(e, cats, { reason: false })).join('')}</ul>` : ''}
      <p class="actions"><button data-act="follows" data-id="${esc(c.id)}" aria-pressed="${isOn(state, 'follows', c.id)}">${isOn(state, 'follows', c.id) ? 'Takip ediliyor' : 'Takip et'}</button></p>
    </article>`;
  };
  const tab = (q, label, on) => `<a class="btn${on ? ' primary' : ''}" href="#/topluluklar${q}">${esc(label)}</a>`;
  return `<h1>Topluluklar</h1>
    <p>Aktif katılım: düzenli gidip insan tanıyabileceğin gruplar. Takip: etkinlik duyuran kurumlar ve izlenecek kanallar.</p>
    <div class="views">${tab('', 'Tümü', !params.tur && !params.alan && !params.id)}${tab('?tur=aktif', 'Aktif katılım', params.tur === 'aktif')}${tab('?tur=pasif', 'Takip', params.tur === 'pasif')}${groups.map((g) => tab(`?alan=${g}`, data.groups[g] ?? g, params.alan === g)).join('')}</div>
    ${chosen.length ? chosen.map(card).join('') : '<p class="empty">Bu başlıkta topluluk yok.</p>'}`;
}

export function growth({ events, cats, params }) {
  const today = dayKey();
  const month = /^\d{4}-\d\d$/.test(params.ay) ? params.ay : today.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const shift = (n) => new Date(Date.UTC(y, m - 1 + n, 15)).toISOString().slice(0, 7);
  const ranked = rank(events, cats, state);
  const weeks = month >= today.slice(0, 7) ? monthPlan(ranked, state, month) : [];
  const summary = monthSummary(state, cats, month);
  const plan = weeks.map((w, i) => `<h3>${i + 1}. hafta: ${esc(niceDay(w.from))} – ${esc(niceDay(w.to))}</h3>${
    w.items.length ? `<ul class="list">${w.items.map((x) => row(x.ev, cats, { reason: false, label: x.slot })).join('')}</ul>` : '<p class="empty">Bu hafta için henüz uygun ilan yok; tarih yaklaştıkça dolar.</p>'}`).join('');
  const past = marks(state, 'attended').sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));

  return `<div class="section-head"><h1>${MONTHS_LONG[m - 1]} ${y}</h1><p><a class="btn" href="#/gelisim?ay=${shift(-1)}">Önceki ay</a> <a class="btn" href="#/gelisim?ay=${shift(1)}">Sonraki ay</a></p></div>
    ${section('Ayın özeti', summary.total ? `
      <p>${summary.total} etkinliğe katıldığını işaretledin; ${summary.social} tanesi sohbet ve tanışma imkânı olan formattaydı.</p>
      <ul class="chips">${summary.byCategory.map((c) => `<li>${esc(c.label)}: ${c.count}</li>`).join('')}</ul>
      ${summary.newAreas.length ? `<p>İlk kez denediğin alanlar: ${esc(summary.newAreas.join(', '))}.</p>` : ''}
      ${summary.untried.length ? `<p>Henüz denemediklerin: ${esc(summary.untried.slice(0, 8).join(', '))}.</p>` : ''}`
      : '<p class="empty">Bu ay işaretlenmiş katılım yok. Gittiğin etkinliğin sayfasında “Katıldım” düğmesine bas; özet yalnızca bundan oluşur.</p>')}
    ${weeks.length ? section('Önerilen plan', `<p class="note">Her hafta farklı türlerden birer öneri. Plan, mevcut ilanlardan kurallarla seçilir ve yeni ilan geldikçe değişir.</p>${plan}`) : ''}
    ${past.length ? section('Katıldıklarım', `<div class="table-wrap"><table><tr><th>Tarih</th><th>Etkinlik</th><th>Alan</th><th></th></tr>${past.map((a) => `<tr><td>${esc(a.date ? niceDay(a.date) : '')}</td><td>${esc(a.title)}</td><td>${esc(cats[a.category]?.label ?? '')}</td><td><button data-act="attended" data-id="${esc(a.id)}">Kaldır</button></td></tr>`).join('')}</table></div>`) : ''}`;
}

export function inbox(ctx) {
  const { events, cats, data } = ctx;
  if (data.inbox) {
    const items = data.inbox.slice().reverse();
    return `<h1>Bildirimler</h1><p class="note">Telegram'a gönderilen bildirimlerin geçmişi.</p>
      ${items.length ? `<div class="actions"><button data-act="readall">Tümünü okundu yap</button></div><ul class="list">${items.map((n) => `<li class="row g-${n.kind === 'iptal' ? 'sahne' : 'dusunce'}"><div class="stub"><strong>${Number(n.at.slice(8, 10))}</strong><small>${MONTHS_LONG[Number(n.at.slice(5, 7)) - 1].slice(0, 3)}</small></div><div class="body"><h3>${n.event ? `<a href="#/e/${esc(n.event)}">${esc(n.title)}</a>` : esc(n.title)}</h3><p class="meta">${esc(n.text)}</p></div><div class="side">${isOn(state, 'read', n.id) ? '<span class="note">okundu</span>' : `<button data-act="read" data-id="${esc(n.id)}">Okundu</button>`}</div></li>`).join('')}</ul>` : '<p class="empty">Henüz bildirim gönderilmedi.</p>'}`;
  }
  const now = istNow();
  const threshold = settingsOf(state).notify.threshold;
  const today = now.slice(0, 10);
  const ranked = rank(events, cats, state, now);
  const fresh = ranked.filter((e) => e.first_seen > data.first_run && e.first_seen >= addDays(today, -7) && e.score.total >= threshold).slice(0, 20);
  const changed = events.filter((e) => e.changes?.length && (isOn(state, 'favorites', e.id) || isOn(state, 'reminders', e.id)));
  const soon = ranked.filter((e) => (isOn(state, 'favorites', e.id) || isOn(state, 'reminders', e.id)) && onDays(e, today, addDays(today, 2), now));
  return `<h1>Bildirimler</h1>
    <p class="note">Bu tarayıcı GitHub'a bağlı değil: burada yalnızca veriden çıkan uyarılar görünür. Telegram geçmişi için <a href="#/ayarlar">eşitlemeyi kur</a>.</p>
    ${section('Favorilerinde değişiklik', list(changed.map((e) => ranked.find((r) => r.id === e.id)).filter(Boolean), cats, {}, 'Favorilerinde tarih ya da durum değişikliği yok.'))}
    ${section('Yaklaşan favorilerin', list(soon, cats, {}, 'Önümüzdeki iki günde favorin yok.'))}
    ${section('Yeni ve yüksek puanlı', list(fresh, cats, {}, 'Son bir haftada eşiği geçen yeni ilan yok.'))}`;
}

export function settings({ cats, data }) {
  const s = settingsOf(state);
  const sync = syncInfo();
  const range = (name, label, value, max) => `<label>${label}: <output>${value}</output><input type="range" name="${name}" min="0" max="${max}" step="1" value="${value}"></label>`;
  const check = (name, label, value) => `<label class="check"><input type="checkbox" name="${name}"${value ? ' checked' : ''}>${label}</label>`;
  const interests = Object.entries(data.groups).filter(([g]) => g !== 'diger').map(([g, name]) => {
    const own = Object.entries(cats).filter(([id]) => groupOf(id) === g);
    return `<details class="panel"><summary>${esc(name)}</summary>${check(`interest:${g}`, 'Tümü', s.interests.includes(g))}${own.map(([id, c]) => check(`interest:${id}`, c.label, s.interests.includes(id))).join('')}</details>`;
  }).join('');
  const health = data.sources ?? {};
  const rows = Object.entries(health).map(([id, h]) => `<tr><td>${esc(id)}</td><td>${h.failures ? `${h.failures} taramadır boş` : 'çalışıyor'}</td><td>${esc(h.count ?? '')}</td><td>${esc((h.last_success ?? '').replace('T', ' ').slice(0, 16))}</td><td>${esc(h.error ?? '')}</td></tr>`).join('');

  return `<h1>Ayarlar</h1>
  <form id="settings">
    ${section('İlgi alanların', `<p class="note">Başlangıç seçimi bir tahmin; kendine göre değiştir.</p>${interests}`)}
    ${section('Puan ağırlıkları', `<p class="note">Toplam her zaman 100'e ölçeklenir.</p><div class="filters"><div class="fields">${Object.entries(CRITERIA).map(([k, label]) => range(`weight:${k}`, label, s.weights[k], 40)).join('')}</div></div>`)}
    ${section('Keşif oranı', `<div class="filters"><div class="fields">${range('mix:interest', 'İlgi alanlarım', s.mix.interest, 100)}${range('mix:untried', 'Denemediğim alanlar', s.mix.untried, 100)}${range('mix:surprise', 'Sürpriz', s.mix.surprise, 100)}</div></div>`)}
    ${section('Bütçe ve görünüm', `<div class="filters"><div class="fields"><label>Etkinlik başına üst sınır (TL, boş = sınırsız)<input type="number" name="budget" min="0" step="50" value="${s.budget ?? ''}"></label></div><div class="checks">${check('showChild', 'Çocuk etkinliklerini de göster', s.showChild)}</div></div>`)}
    ${section('Telegram bildirimleri', `<div class="filters"><div class="checks">${check('notify:instant', 'Anlık fırsatlar', s.notify.instant)}${check('notify:weekly', 'Pazartesi raporu', s.notify.weekly)}${check('notify:weekend', 'Cuma hafta sonu raporu', s.notify.weekend)}${check('notify:monthly', 'Aylık plan', s.notify.monthly)}</div>
      <div class="fields">${range('notify:threshold', 'Anlık bildirim puan eşiği', s.notify.threshold, 100)}${range('notify:maxPerDay', 'Günde en fazla bildirim', s.notify.maxPerDay, 12)}<label>Sessiz saat başı<input type="time" name="quiet:from" value="${esc(s.quiet.from)}"></label><label>Sessiz saat sonu<input type="time" name="quiet:to" value="${esc(s.quiet.to)}"></label></div>
      <p class="note">Anlık bildirim istemediğin alanlar:</p><div class="checks">${Object.entries(data.groups).filter(([g]) => g !== 'diger').map(([g, name]) => check(`mute:${g}`, name, s.notify.mutedGroups.includes(g))).join('')}</div></div>`)}
    <p class="actions"><button type="button" data-act="reset">Ayarları varsayılana döndür</button></p>
  </form>
  ${section('Telegram ve cihazlar arası eşitleme', `<form id="sync" class="filters"><p class="note">Yalnızca durum reposuna, yalnızca “Contents: read and write” yetkisi olan bir fine-grained token kullan. Token bu tarayıcıda saklanır. Kurulum adımları KURULUM.md dosyasında.</p>
      <div class="fields"><label>Durum reposu (kullanıcı/repo)<input name="repo" value="${esc(sync?.repo ?? '')}" autocomplete="off"></label><label>Token<input name="token" type="password" value="" placeholder="${sync ? 'kayıtlı' : 'github_pat_…'}" autocomplete="off"></label></div>
      <p class="actions"><button class="primary">Bağlan</button>${sync ? '<button type="button" data-act="disconnect">Bağlantıyı kaldır</button>' : ''}</p><p class="note">${esc(syncStatus)}</p></form>`)}
  ${section('Yedek', '<p class="actions"><button data-act="export">Verilerimi indir</button><label>Yedekten yükle<input type="file" id="import" accept="application/json"></label></p>')}
  ${section('Sistem durumu', `<p class="note">Son veri: ${esc((data.generated_at ?? '').replace('T', ' ').slice(0, 16))}. ${data.stats ? `${data.stats.events} etkinlik, ${data.stats.sources_ok}/${data.stats.sources_total} kaynak.` : ''}</p>${rows ? `<div class="table-wrap"><table><tr><th>Kaynak</th><th>Durum</th><th>Öğe</th><th>Son başarı</th><th>Hata</th></tr>${rows}</table></div>` : ''}`)}`;
}

export function settingsPatch(form) {
  const s = structuredClone(settingsOf(state));
  const interests = [];
  const muted = [];
  for (const el of form.elements) {
    if (!el.name) continue;
    const [group, key] = el.name.split(':');
    const value = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
    if (group === 'interest') { if (value) interests.push(key); } else if (group === 'mute') { if (value) muted.push(key); }
    else if (group === 'weight') s.weights[key] = value;
    else if (group === 'mix' || group === 'notify' || group === 'quiet') s[group][key] = value;
    else if (group === 'budget') s.budget = el.value === '' ? null : Number(el.value);
    else s[group] = value;
  }
  s.interests = interests;
  s.notify.mutedGroups = muted;
  return s;
}
export { DEFAULT_SETTINGS };
