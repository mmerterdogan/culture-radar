// Every ~10 minutes: answer commands and button presses, then send due notifications.
import { pathToFileURL } from 'node:url';
import { istNow } from '../site/js/scoring.js';
import { loadData, openStore, loadPersonal, savePersonal, telegram } from './lib.mjs';
import { command, press, COMMANDS } from './commands.mjs';
import { plan, remember } from './notify.mjs';
import { split, esc } from './format.mjs';

export async function run({ tg, store, data, chatId, site, now }) {
  const updates = await tg.call('getUpdates', { timeout: 0, allowed_updates: ['message', 'callback_query'] });
  const personal = await loadPersonal(store);
  const { state, sent } = personal;
  const ctx = { data, state, now, site, persist: Boolean(store) };
  let handled = 0;

  for (const update of updates) {
    const message = update.message ?? update.callback_query?.message;
    const from = String(message?.chat?.id ?? '');
    if (!chatId) {
      // setup only: tell whoever writes their own chat id, do nothing else
      if (update.message) await tg.send(from, { text: `Chat id: <code>${esc(from)}</code>\nBunu GitHub'da TELEGRAM_CHAT_ID secret'ı olarak ekle.` });
      continue;
    }
    if (from !== String(chatId)) continue; // not the owner: stay silent
    handled += 1;
    try {
      if (update.callback_query) {
        const query = update.callback_query;
        const keyboard = store ? press(query.data, message.reply_markup?.inline_keyboard, ctx) : null;
        // the query is usually too old to answer by the time we get to it; that is expected
        await tg.call('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
        if (keyboard) await tg.call('editMessageReplyMarkup', { chat_id: from, message_id: message.message_id, reply_markup: { inline_keyboard: keyboard } }).catch(() => {});
        else if (!store) await tg.send(from, { text: 'Kayıt tutulamıyor: durum reposu kurulu değil (KURULUM.md, STATE_PAT).' });
      } else if (update.message?.text) {
        for (const reply of command(update.message.text, ctx)) for (const part of split(reply)) await tg.send(from, part);
      }
    } catch (error) {
      console.error(`güncelleme işlenemedi: ${error.message}`);
    }
  }
  // confirm what we processed so Telegram does not deliver it again
  if (updates.length) await tg.call('getUpdates', { offset: updates.at(-1).update_id + 1, limit: 1, timeout: 0 });

  let notified = 0;
  if (chatId && store) {
    // first ever run: everything already listed counts as seen
    sent.baseline ??= now;
    const out = plan(data, state, sent, now, site);
    for (const m of out.messages) for (const part of split(m)) await tg.send(chatId, part);
    remember(sent, out.keys, now);
    personal.inbox = [...personal.inbox, ...out.inbox].slice(-200);
    notified = out.messages.length;
    if (!sent.commands) {
      await tg.call('setMyCommands', { commands: COMMANDS.map(([cmd, description]) => ({ command: cmd, description })) });
      sent.commands = now;
    }
  }
  await savePersonal(store, personal);
  return { updates: updates.length, handled, notified };
}

async function main() {
  if (!process.env.TELEGRAM_TOKEN) {
    console.log('TELEGRAM_TOKEN tanımlı değil; bot atlandı.');
    return;
  }
  const result = await run({
    tg: telegram(), store: openStore(), data: await loadData(),
    chatId: process.env.TELEGRAM_CHAT_ID || '', site: process.env.SITE_URL || '', now: istNow(),
  });
  console.log(`bot: ${result.updates} güncelleme, ${result.handled} işlendi, ${result.notified} bildirim`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
