// Scheduled reports: node bot/report.mjs weekly|weekend|monthly [--at HH:MM] [--force]
import { pathToFileURL } from 'node:url';
import {
  rank, mixPicks, specialList, onDays, weekendRange, addDays, settingsOf, monthPlan, monthSummary, istNow,
} from '../site/js/scoring.js';
import { loadData, openStore, loadPersonal, savePersonal, telegram } from './lib.mjs';
import { esc, listMessage, split, niceDay, weekOf, when } from './format.mjs';
import { remember } from './notify.mjs';

const siteButton = (site, text, hash = '') => [[{ text, url: `${site}${hash}` }]];
const short = (ev, now, site) => `• <a href="${esc(`${site}#/e/${ev.id}`)}">${esc(ev.title)}</a>\n  ${esc(when(ev, now))}${ev.district ? `, ${esc(ev.district)}` : ''}`;

export function weekly(data, state, now, site) {
  const today = now.slice(0, 10);
  const ranked = rank(data.events, data.cats, state, now);
  const settings = settingsOf(state);
  const week = ranked.filter((e) => !e.ongoing && onDays(e, today, addDays(today, 7), now));
  const picks = mixPicks(week, 5, settings);
  const shown = new Set(picks.map((e) => e.id));
  const take = (list, n) => list.filter((e) => !shown.has(e.id)).slice(0, n).map((e) => { shown.add(e.id); return e; });
  const block = (title, list) => (list.length ? `<b>${title}</b>\n${list.map((e) => short(e, now, site)).join('\n')}` : '');

  const big = ranked.filter((e) => (e.tags.includes('festival') || e.tags.includes('nadir')) && onDays(e, addDays(today, 8), addDays(today, 75), now));
  const communities = data.communities.filter((c) => (c.added_at ?? '') >= addDays(today, -7)).slice(0, 4);
  const rest = [
    block('Kaçırma', take(specialList('kacirma', week, data.cats, state, 12, now), 3)),
    block('Ücretsiz', take(specialList('ucretsiz', week, data.cats, state, 12, now), 3)),
    block('Yeni bir şey dene', take(specialList('ilk', week, data.cats, state, 12, now), 3)),
    block('İnsanlarla tanış', take(specialList('tanisma', week, data.cats, state, 12, now), 3)),
    communities.length ? `<b>Yeni topluluklar</b>\n${communities.map((c) => `• <a href="${esc(`${site}#/topluluklar?id=${c.id}`)}">${esc(c.name)}</a>`).join('\n')}` : '',
    block('Uzaktaki büyük etkinlikler', take(big, 4)),
  ].filter(Boolean).join('\n\n');

  return [
    listMessage(`Haftalık kültür raporu, ${niceDay(today)}`, picks, { now, site, state, max: 5, empty: 'Bu hafta için uygun etkinlik bulunamadı.' }),
    { text: rest || 'Bu hafta ek başlık yok.', keyboard: siteButton(site, 'Sitede tümünü gör') },
  ];
}

export function weekend(data, state, now, site) {
  const today = now.slice(0, 10);
  const [saturday, sunday] = weekendRange(today);
  // only what can still be attended: rank() already drops sessions that have started
  const ranked = rank(data.events, data.cats, state, now).filter((e) => !e.ongoing && e.status !== 'tukendi' && onDays(e, saturday, sunday, now));
  return [listMessage(`Hafta sonu, ${niceDay(saturday)} – ${niceDay(sunday)}`, mixPicks(ranked, 8, settingsOf(state), 2), { now, site, state })];
}

export function monthly(data, state, now, site) {
  const month = now.slice(0, 7);
  const previous = addDays(`${month}-01`, -1).slice(0, 7);
  const ranked = rank(data.events, data.cats, state, now);
  const last = monthSummary(state, data.cats, previous);
  const summary = last.total
    ? `Geçen ay ${last.total} etkinliğe katıldın (${last.social} tanesi sosyal formatta).${last.newAreas.length ? ` İlk kez: ${last.newAreas.join(', ')}.` : ''}`
    : 'Geçen ay için işaretlenmiş katılım yok.';
  const weeks = monthPlan(ranked, state, month, now).map((w, i) => `<b>${i + 1}. hafta</b> (${niceDay(w.from)} – ${niceDay(w.to)})\n${w.items.map((x) => `• ${esc(x.slot)}: <a href="${esc(`${site}#/e/${x.ev.id}`)}">${esc(x.ev.title)}</a>`).join('\n') || 'Henüz uygun ilan yok.'}`).join('\n\n');
  const tried = last.untried.slice(0, 5);
  return [{ text: `<b>Aylık kültür planı</b>\n${esc(summary)}\n\n${weeks}${tried.length ? `\n\nHenüz denemediklerin: ${esc(tried.join(', '))}.` : ''}`, keyboard: siteButton(site, 'Planı sitede aç', '#/gelisim') }];
}

export const REPORTS = { weekly, weekend, monthly };
export const reportKey = (kind, today) => (kind === 'monthly' ? `monthly:${today.slice(0, 7)}` : `${kind}:${weekOf(today)}`);

export async function send(kind, { tg, store, data, chatId, site, now, force = false, late = false }) {
  const personal = await loadPersonal(store);
  const { state, sent } = personal;
  const key = reportKey(kind, now.slice(0, 10));
  if (!force && sent.keys[key]) return 'zaten gönderilmiş';
  if (!force && !settingsOf(state).notify[kind]) return 'ayarlardan kapalı';
  const messages = REPORTS[kind](data, state, now, site);
  if (late) messages[0].text = `(Rapor gecikmeli gönderildi.)\n${messages[0].text}`;
  for (const m of messages) for (const part of split(m)) await tg.send(chatId, part);
  remember(sent, [key], now);
  personal.inbox = [...personal.inbox, { id: key, at: now, kind: 'rapor', title: { weekly: 'Haftalık rapor', weekend: 'Hafta sonu raporu', monthly: 'Aylık plan' }[kind], text: "Ayrıntılar Telegram'da." }].slice(-200);
  await savePersonal(store, personal);
  return 'gönderildi';
}

/** Minutes until HH:MM Istanbul time today (negative = already past). */
export const minutesUntil = (at, now) => {
  const [h, m] = at.split(':').map(Number);
  return h * 60 + m - (Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16)));
};

async function main() {
  const [kind, ...args] = process.argv.slice(2);
  if (!REPORTS[kind]) throw new Error('kullanım: node bot/report.mjs weekly|weekend|monthly [--at HH:MM] [--force]');
  const { TELEGRAM_TOKEN, TELEGRAM_CHAT_ID, SITE_URL } = process.env;
  if (!TELEGRAM_TOKEN || !TELEGRAM_CHAT_ID) {
    console.log('Telegram secretları tanımlı değil; rapor atlandı.');
    return;
  }
  const at = args[args.indexOf('--at') + 1];
  let late = false;
  if (args.includes('--at')) {
    const wait = minutesUntil(at, istNow());
    if (wait > 0 && wait <= 90) await new Promise((resolve) => setTimeout(resolve, wait * 60e3));
    late = wait < -60;
  }
  const result = await send(kind, {
    tg: telegram(), store: openStore(), data: await loadData(), chatId: TELEGRAM_CHAT_ID,
    site: SITE_URL || '', now: istNow(), force: args.includes('--force'), late,
  });
  console.log(`${kind}: ${result}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
