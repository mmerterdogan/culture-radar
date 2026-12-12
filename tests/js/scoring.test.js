import test from 'node:test';
import assert from 'node:assert/strict';
import { rank, mixPicks, scoreEvent, settingsOf, onDays, weekendRange, monthPlan, DEFAULT_SETTINGS } from '../../site/js/scoring.js';
import { cats, ev, NOW } from './helpers.mjs';
import { emptyState, merge, setMark, setSettings } from '../../site/js/state-merge.js';

test('rank drops past, cancelled, hidden and child events', () => {
  const state = setMark(emptyState(), 'hidden', 'gizli', true);
  const events = [ev('ok', 'sahne.tiyatro'), ev('gizli', 'sahne.tiyatro'), ev('iptal', 'sahne.tiyatro', { status: 'iptal' }),
    ev('eski', 'sahne.tiyatro', { sessions: [{ start: '2026-12-01T20:00+03:00' }] }), ev('cocuk', 'sahne.tiyatro', { child: true })];
  assert.deepEqual(rank(events, cats, state, NOW).map((e) => e.id), ['ok']);
});

test('score parts add up and follow the weights', () => {
  const state = emptyState();
  const score = scoreEvent(ev('a', 'sahne.opera'), cats, state);
  assert.ok(Math.abs(score.parts.reduce((s, p) => s + p.points, 0) - score.total) <= 3);
  setSettings(state, { weights: { culture: 0, novelty: 0, social: 100, quality: 0, uniqueness: 0, value: 0, access: 0 } });
  assert.equal(scoreEvent(ev('a', 'sahne.opera'), cats, state).total, 30);
});

test('attending a category lowers its novelty', () => {
  const state = emptyState();
  const before = scoreEvent(ev('a', 'sahne.opera'), cats, state).total;
  setMark(state, 'attended', 'x', true, { category: 'sahne.opera', date: '2026-12-01' });
  assert.ok(scoreEvent(ev('a', 'sahne.opera'), cats, state).total < before);
});

test('mix respects discovery ratios', () => {
  const events = [];
  for (let i = 0; i < 6; i += 1) events.push(ev(`i${i}`, 'gorsel.sergi'), ev(`u${i}`, 'muzik.populer'), ev(`s${i}`, 'sahne.opera'));
  const picks = mixPicks(rank(events, cats, emptyState(), NOW), 10, DEFAULT_SETTINGS, 10);
  const count = (b) => picks.filter((p) => p.score.bucket === b).length;
  assert.deepEqual([count('interest'), count('untried'), count('surprise')], [5, 3, 2]);
});

test('dates: running exhibitions count, weekend is Sat-Sun', () => {
  const show = ev('a', 'gorsel.sergi', { sessions: [{ start: '2026-06-01T00:00+03:00', end: '2027-01-01T00:00+03:00', date_only: true }] });
  assert.ok(onDays(show, '2026-12-20', '2026-12-20', NOW));
  assert.deepEqual(weekendRange('2026-12-12'), ['2026-12-12', '2026-12-13']);
  assert.deepEqual(weekendRange('2026-12-18'), ['2026-12-19', '2026-12-20']);
  assert.deepEqual(weekendRange('2026-12-13'), ['2026-12-13', '2026-12-13']);
});

test('month plan never repeats an event', () => {
  const events = ['sahne.tiyatro', 'dusunce.felsefe', 'gorsel.sergi', 'sosyal.dil'].map((c, i) => ev(`p${i}`, c));
  const ids = monthPlan(rank(events, cats, emptyState(), NOW), emptyState(), '2026-12', NOW).flatMap((w) => w.items.map((x) => x.ev.id));
  assert.equal(ids.length, new Set(ids).size);
  assert.ok(ids.length >= 3);
});

test('merge keeps the newest entry from either side', () => {
  const a = setMark(emptyState(), 'favorites', 'x', true, {}, 100);
  const b = setMark(emptyState(), 'favorites', 'x', false, {}, 200);
  assert.equal(merge(a, b).marks.favorites.x.on, false);
  assert.equal(merge(b, a).marks.favorites.x.on, false);
  assert.equal(settingsOf(merge(setSettings(a, { budget: 5 }, 300), b)).budget, 5);
});
