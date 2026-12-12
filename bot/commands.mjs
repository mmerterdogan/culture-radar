// Commands and button presses -> messages and state changes. No I/O here.
import {
  rank, mixPicks, specialList, onDays, weekendRange, addDays, settingsOf, marks, isOn, groupOf, monthPlan,
} from '../site/js/scoring.js';
import { setMark, setSettings } from '../site/js/state-merge.js';
import { esc, listMessage, niceDay } from './format.mjs';

export const COMMANDS = [
  ['bugun', 'Bugünün seçkisi'], ['yarin', 'Yarın'], ['hafta', 'Bu haftanın en iyileri'], ['haftasonu', 'Hafta sonu'],
  ['ucretsiz', 'Ücretsiz ve nitelikli'], ['tiyatro', 'Tiyatro'], ['sinema', 'Sinema'], ['bale', 'Bale'], ['opera', 'Opera'],
  ['konser', 'Konserler'], ['sergi', 'Sergiler'], ['topluluk', 'Topluluklar'], ['kesfet', 'Denemediğin alanlar'],
  ['favoriler', 'Favorilerin'], ['plan', 'Bu ayın planı'], ['ayarlar', 'Bildirim ayarların'], ['yardim', 'Komut listesi'],
];

const BY_CATEGORY = {
  tiyatro: (c) => c === 'sahne.tiyatro', sinema: (c) => groupOf(c) === 'sinema', bale: (c) => c === 'sahne.bale',
  opera: (c) => c === 'sahne.opera', konser: (c) => groupOf(c) === 'muzik' && c !== 'muzik.elektronik', sergi: (c) => groupOf(c) === 'gorsel',
};

export const help = () => ({ text: `<b>Komutlar</b>\n${COMMANDS.map(([c, d]) => `/${c} – ${d}`).join('\n')}\n\nDüğmeler ve komutlar yaklaşık 10–15 dakika içinde işlenir.`, keyboard: [] });

/** ctx: {data, state, now, site, persist} */
export function command(text, ctx) {
  const { data, state, now, site } = ctx;
  const [raw, arg = ''] = text.trim().split(/\s+/, 2);
  const name = raw.toLowerCase().replace(/^\//, '').split('@')[0].replace(/ü/g, 'u').replace(/ı/g, 'i').replace(/ş/g, 's');
  const today = now.slice(0, 10);
  const ranked = rank(data.events, data.cats, state, now);
  const settings = settingsOf(state);
  const opts = { now, site, state };
  const out = (title, events, extra = {}) => [listMessage(title, events, { ...opts, ...extra })];
  const best = (list, n = 8) => mixPicks(list, n, settings, 3);
  const between = (from, to) => ranked.filter((e) => onDays(e, from, to, now));
  const dated = (from, to) => best(between(from, to).filter((e) => !e.ongoing));

  switch (name) {
    case 'start':
      return [{ text: 'Merhaba. Pazartesi 09.00 haftalık rapor, Cuma 17.00 hafta sonu raporu gelir; yüksek puanlı yeni etkinlikleri ayrıca haber veririm.', keyboard: [] }, help()];
    case 'yardim': case 'help': return [help()];
    case 'bugun': return out('Bugün', dated(today, today), { empty: 'Bugün için kayıtlı etkinlik kalmadı.' });
    case 'yarin': return out(`Yarın, ${niceDay(addDays(today, 1))}`, dated(addDays(today, 1), addDays(today, 1)));
    case 'hafta': return out('Bu haftanın en iyileri', dated(today, addDays(today, 7)));
    case 'haftasonu': { const [a, b] = weekendRange(today); return out('Hafta sonu', dated(a, b)); }
    case 'ucretsiz': return out('Ücretsiz ve nitelikli', specialList('ucretsiz', ranked, data.cats, state, 8, now));
    case 'tiyatro': case 'sinema': case 'bale': case 'opera': case 'konser': case 'sergi':
      return out(name[0].toUpperCase() + name.slice(1), ranked.filter((e) => BY_CATEGORY[name](e.category)), { empty: `Listede şu an ${name} yok.` });
    case 'kesfet': return out('İlk kez deneyebileceklerin', specialList('ilk', ranked, data.cats, state, 8, now));
    case 'favoriler': {
      const ids = new Set(marks(state, 'favorites').map((f) => f.id));
      return out('Favorilerin', ranked.filter((e) => ids.has(e.id)), { empty: 'Henüz favorin yok ya da favorilerinin tarihi geçti.', max: 10 });
    }
    case 'topluluk': {
      const all = data.communities.filter((c) => c.kind === 'aktif');
      if (!all.length) return [{ text: 'Topluluk veritabanı henüz boş.', keyboard: [] }];
      const shown = all.slice().sort((a, b) => (b.social ?? 0) - (a.social ?? 0)).slice(0, 8);
      return [{
        text: `<b>Düzenli katılabileceğin topluluklar</b>\n\n${shown.map((c) => `<b>${esc(c.name)}</b>\n${esc(c.purpose)}\n${esc([c.frequency, c.location, c.fee].filter(Boolean).join(' · '))}`).join('\n\n')}`,
        keyboard: [[{ text: 'Tümünü sitede gör', url: `${site}#/topluluklar` }]],
      }];
    }
    case 'plan': {
      const weeks = monthPlan(ranked, state, today.slice(0, 7), now);
      const body = weeks.map((w, i) => `<b>${i + 1}. hafta</b> (${niceDay(w.from)} – ${niceDay(w.to)})\n${w.items.map((x) => `• ${esc(x.slot)}: <a href="${esc(`${site}#/e/${x.ev.id}`)}">${esc(x.ev.title)}</a>`).join('\n') || 'Henüz uygun ilan yok.'}`).join('\n\n');
      return [{ text: `<b>Bu ayın planı</b>\n\n${body}`, keyboard: [[{ text: 'Sitede aç', url: `${site}#/gelisim` }]] }];
    }
    case 'ayarlar': {
      const n = settings.notify;
      const onOff = (v) => (v ? 'açık' : 'kapalı');
      if (ctx.persist && /^\d+$/.test(arg)) {
        setSettings(state, { notify: { ...n, threshold: Math.min(100, Number(arg)) } });
        return [{ text: `Anlık bildirim eşiği ${Math.min(100, Number(arg))} oldu.`, keyboard: [] }];
      }
      return [{
        text: `<b>Ayarların</b>\nAnlık bildirim: ${onOff(n.instant)} (eşik ${n.threshold}, günde en çok ${n.maxPerDay})\nPazartesi raporu: ${onOff(n.weekly)}\nHafta sonu raporu: ${onOff(n.weekend)}\nAylık plan: ${onOff(n.monthly)}\nSessiz saat: ${esc(settings.quiet.from)}–${esc(settings.quiet.to)}\n\nEşiği buradan değiştirebilirsin: <code>/ayarlar 80</code>`,
        keyboard: [[{ text: 'Tüm ayarlar (site)', url: `${site}#/ayarlar` }]],
      }];
    }
    default:
      return [{ text: 'Bu komutu bilmiyorum. /yardim yazarak listeyi görebilirsin.', keyboard: [] }];
  }
}

const KINDS = { f: 'favorites', r: 'reminders', h: 'hidden' };

/** Toggle a mark; returns the keyboard with the pressed button relabelled, or null if unknown. */
export function press(callbackData, keyboard, ctx) {
  const [code, id] = String(callbackData).split(':');
  const kind = KINDS[code];
  if (!kind || !id) return null;
  const ev = ctx.data.events.find((e) => e.id === id);
  const on = !isOn(ctx.state, kind, id);
  setMark(ctx.state, kind, id, on, ev ? { title: ev.title, category: ev.category } : {});
  const labels = {
    f: on ? '✓ Favori' : '⭐ Favori', r: on ? '✓ Hatırlat' : '🔔 Hatırlat', h: on ? '✓ Gizlendi (geri al)' : '✕ İlgilenmiyorum',
  };
  return (keyboard ?? []).map((row) => row.map((b) => (b.callback_data === callbackData ? { ...b, text: labels[code] } : b)));
}
