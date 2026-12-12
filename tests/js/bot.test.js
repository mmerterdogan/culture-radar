import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { emptyState, setMark } from '../../site/js/state-merge.js';
import { command, press, COMMANDS } from '../../bot/commands.mjs';
import { plan, remember, isQuiet } from '../../bot/notify.mjs';
import { run } from '../../bot/poll.mjs';
import { send } from '../../bot/report.mjs';
import { githubStore } from '../../bot/lib.mjs';
import { cats, ev, NOW } from './helpers.mjs';

const data = (events) => ({ events, cats, groups: {}, communities: [], guides: [] });
const SITE = 'https://site.example/';
const NOON = '2026-12-12T12:00+03:00';
const good = { culture: 1, social: 1, quality: 1, uniqueness: 1, value: 1, access: 1 };
const fresh = (id, extra = {}) => ev(id, 'dusunce.felsefe', { subs: good, first_seen: '2026-12-12T10:00+03:00', ...extra });

test('every command answers with escaped text and short callback data', () => {
  const ctx = { data: data([ev('aaaaaaaaaaaa', 'sahne.tiyatro', { title: 'A <b> & B' })]), state: emptyState(), now: NOON, site: SITE, persist: true };
  for (const [name] of COMMANDS) {
    const replies = command(`/${name}`, ctx);
    assert.ok(replies[0].text.length > 0, name);
    for (const r of replies) {
      assert.ok(!r.text.includes('<b> &'), name);
      for (const b of (r.keyboard ?? []).flat()) assert.ok(!b.callback_data || Buffer.byteLength(b.callback_data) <= 64);
    }
  }
});

test('pressing favourite toggles state and relabels the button', () => {
  const ctx = { data: data([ev('abc', 'sahne.tiyatro')]), state: emptyState() };
  const keyboard = [[{ text: '⭐ Favori', callback_data: 'f:abc' }]];
  assert.equal(press('f:abc', keyboard, ctx)[0][0].text, '✓ Favori');
  assert.equal(ctx.state.marks.favorites.abc.on, true);
  assert.equal(press('zz:abc', keyboard, ctx), null);
});

test('quiet hours wrap around midnight', () => {
  const quiet = { from: '23:00', to: '08:00' };
  assert.ok(isQuiet('2026-12-12T23:30+03:00', quiet));
  assert.ok(isQuiet('2026-12-12T07:59+03:00', quiet));
  assert.ok(!isQuiet('2026-12-12T12:00+03:00', quiet));
});

test('new events notify once, not at night, merged when many, never the backlog', () => {
  const sent = { keys: {}, baseline: '2026-12-12T09:00+03:00' };
  const events = [fresh('n1'), fresh('old', { first_seen: '2026-12-11T10:00+03:00' })];
  assert.equal(plan(data(events), emptyState(), sent, '2026-12-12T23:30+03:00', SITE).messages.length, 0);
  const first = plan(data(events), emptyState(), sent, NOON, SITE);
  assert.equal(first.messages.length, 1);
  assert.ok(first.keys.includes('new:n1') && !first.keys.includes('new:old'));
  remember(sent, first.keys, NOON);
  assert.equal(plan(data(events), emptyState(), sent, NOON, SITE).messages.length, 0);
  const many = [fresh('m1'), fresh('m2'), fresh('m3')];
  assert.equal(plan(data(many), emptyState(), sent, NOON, SITE).messages.length, 1);
});

test('cancellation and reminders of saved events are sent', () => {
  const state = setMark(setMark(emptyState(), 'favorites', 'c', true), 'reminders', 'r', true);
  const events = [ev('c', 'sahne.tiyatro', { status: 'iptal' }), ev('r', 'sahne.tiyatro', { sessions: [{ start: '2026-12-13T20:00+03:00' }] })];
  const out = plan(data(events), state, { keys: {} }, NOON, SITE);
  assert.deepEqual(out.inbox.map((n) => n.kind).sort(), ['hatirlatma', 'iptal']);
});

const fakeTelegram = (updates = []) => {
  const log = { sent: [], calls: [] };
  return {
    log,
    async call(method, body) {
      log.calls.push([method, body]);
      return method === 'getUpdates' && !body.offset ? updates : {};
    },
    async send(chat, message) { log.sent.push([chat, message.text]); },
  };
};

const tempStore = async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cr-'));
  process.env.STATE_DIR = dir;
  const { openStore } = await import('../../bot/lib.mjs');
  return { dir, store: openStore() };
};

test('poll answers only the owner, confirms updates and saves marks', async () => {
  const { dir, store } = await tempStore();
  const tg = fakeTelegram([
    { update_id: 7, message: { chat: { id: 1 }, text: '/bugun' } },
    { update_id: 8, message: { chat: { id: 666 }, text: '/favoriler' } },
    { update_id: 9, callback_query: { id: 'q', data: 'f:abc', message: { message_id: 3, chat: { id: 1 }, reply_markup: { inline_keyboard: [[{ text: '⭐ Favori', callback_data: 'f:abc' }]] } } } },
  ]);
  const result = await run({ tg, store, data: data([ev('abc', 'sahne.tiyatro')]), chatId: '1', site: SITE, now: NOON });
  assert.equal(result.handled, 2);
  assert.ok(tg.log.sent.every(([chat]) => chat === '1'));
  assert.ok(tg.log.calls.some(([m, b]) => m === 'getUpdates' && b.offset === 10));
  const saved = JSON.parse(await readFile(path.join(dir, 'state.json'), 'utf8'));
  assert.equal(saved.marks.favorites.abc.on, true);
});

test('without an owner the bot only reveals the sender their own chat id', async () => {
  const tg = fakeTelegram([{ update_id: 1, message: { chat: { id: 42 }, text: '/favoriler' } }]);
  await run({ tg, store: null, data: data([]), chatId: '', site: SITE, now: NOON });
  assert.equal(tg.log.sent.length, 1);
  assert.match(tg.log.sent[0][1], /42/);
});

test('a report is sent once per week', async () => {
  const { store } = await tempStore();
  const tg = fakeTelegram();
  const args = { tg, store, data: data([ev('abc', 'sahne.tiyatro')]), chatId: '1', site: SITE, now: '2026-12-14T09:00+03:00' };
  assert.equal(await send('weekly', args), 'gönderildi');
  assert.equal(await send('weekly', args), 'zaten gönderilmiş');
  assert.equal(await send('weekend', { ...args, now: '2026-12-18T17:00+03:00' }), 'gönderildi');
});

test('state repo write retries after a conflict', async () => {
  let puts = 0;
  const fake = async (url, init = {}) => {
    if (init.method === 'PUT') { puts += 1; return puts === 1 ? { ok: false, status: 409 } : { ok: true, status: 200, json: async () => ({ content: { sha: 'b' } }) }; }
    return { ok: true, status: 200, json: async () => ({ sha: 'a', content: Buffer.from('{"n":1}').toString('base64') }) };
  };
  const store = githubStore('u/r', 't', fake);
  assert.deepEqual(await store.write('x.json', { m: 2 }, (remote, mine) => ({ ...remote, ...mine })), { n: 1, m: 2 });
});
