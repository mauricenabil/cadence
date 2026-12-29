// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';

import { addDays, logicalToday, monthEnd, weekInfo, weekStart, weekday } from '../js/domain/dates.js';
import { archive, isDue, pause, restore, resume, valueOn, withRule } from '../js/domain/habit.js';
import { dayStats, indexLogs, monthStats, percent, recentRate, streaks, weekQuota, weekStats } from '../js/domain/stats.js';
import { BackupError, buildBackup, historyCsv, parseBackup } from '../js/domain/transfer.js';
import { starterData } from '../js/seed.js';

// 2026-12-26 is a Saturday.
const SAT = '2026-12-26';
const SUN = '2026-12-27';
const MON = '2026-12-28';

const habit = (id, createdOn = SAT, rule = {}) => ({
  id,
  name: id,
  icon: '✅',
  categoryId: 'work',
  order: 0,
  createdOn,
  rules: [{ from: createdOn, type: 'daily', days: [], timesPerWeek: 3, successPct: null, ...rule }],
  pauses: [],
  archivedOn: null,
});
const done = (habitId, date) => ({ habitId, date, status: 'done' });
const skipped = (habitId, date) => ({ habitId, date, status: 'skipped' });

test('dates: weeks start on Saturday and cross the year', () => {
  assert.equal(weekday(SAT), 6);
  assert.equal(weekStart(MON), SAT);
  assert.equal(weekStart(SAT), SAT);
  assert.equal(weekStart('2027-01-01'), SAT);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(monthEnd('2027-02-10'), '2027-02-28');
  assert.deepEqual(weekInfo('2027-01-01'), { month: '2026-12', index: 5 });
});

test('dates: before the day-start hour it is still yesterday', () => {
  assert.equal(logicalToday(new Date(2026, 11, 29, 1, 30), 4), MON);
  assert.equal(logicalToday(new Date(2026, 11, 29, 4, 0), 4), '2026-12-29');
  assert.equal(logicalToday(new Date(2026, 11, 29, 0, 10), 0), '2026-12-29');
});

test('acceptance: adding a habit today leaves yesterday unchanged', () => {
  const habits = [habit('a')];
  const index = indexLogs([done('a', SUN)]);
  const before = dayStats(habits, index, SUN);
  const after = dayStats([...habits, habit('b', MON)], index, SUN);
  assert.deepEqual(after, before);
  assert.equal(percent(after), 100);
});

test('acceptance: changing the schedule or archiving keeps old days', () => {
  const index = indexLogs([done('a', SAT)]);
  const a = habit('a');
  const b = habit('b');
  const before = [SAT, SUN].map((d) => dayStats([a, b], index, d));
  const changed = withRule(a, { type: 'days', days: [5], timesPerWeek: 3, successPct: null }, MON);
  const archived = archive(b, MON);
  assert.deepEqual([SAT, SUN].map((d) => dayStats([changed, archived], index, d)), before);
  assert.equal(dayStats([changed, archived], index, MON).due, 0);
});

test('restoring an archived habit never creates missed days', () => {
  const restored = restore(archive(habit('a'), SUN), '2026-12-30');
  assert.equal(restored.archivedOn, null);
  assert.equal(isDue(restored, SAT), true);
  for (const day of [SUN, MON, '2026-12-29']) assert.equal(isDue(restored, day), false, day);
  assert.equal(isDue(restored, '2026-12-30'), true);
});

test('pause and resume exclude only the paused days', () => {
  const paused = pause(habit('a'), SUN);
  assert.equal(isDue(paused, SAT), true);
  assert.equal(isDue(paused, MON), false);
  const resumed = resume(paused, '2026-12-29');
  assert.equal(isDue(resumed, MON), false);
  assert.equal(isDue(resumed, '2026-12-29'), true);
  // Paused and resumed the same day: nothing is lost.
  assert.deepEqual(resume(pause(habit('a'), MON), MON).pauses, []);
});

test('acceptance: Saturday done, Sunday missed, Monday done -> current streak 1', () => {
  const index = indexLogs([done('a', SAT), done('a', MON)]);
  assert.equal(streaks(habit('a'), index, MON).current, 1);
});

test('streaks: an unfinished today and a skipped day do not break them', () => {
  const index = indexLogs([done('a', SAT), skipped('a', SUN), done('a', MON)]);
  assert.deepEqual(streaks(habit('a'), index, MON), { current: 2, best: 2, unit: 'day' });
  assert.equal(streaks(habit('a'), index, '2026-12-29').current, 2);
  assert.equal(streaks(habit('a'), index, '2026-12-30').current, 0);
  assert.equal(streaks(habit('a'), index, '2026-12-30').best, 2);
});

test('skip removes the day from the percentage', () => {
  const stats = dayStats([habit('a'), habit('b')], indexLogs([done('a', SAT), skipped('b', SAT)]), SAT);
  assert.deepEqual(stats, { done: 1, due: 1 });
});

test('weekly habits count in the week, capped at the target, not in the day', () => {
  const gym = habit('g', SAT, { type: 'weekly', timesPerWeek: 3 });
  const index = indexLogs([done('g', SAT), done('g', SUN)]);
  assert.deepEqual(dayStats([gym], index, SAT), { done: 0, due: 0 });
  assert.deepEqual(weekStats([gym], index, MON, MON), { done: 2, due: 3 });
  const over = indexLogs([SAT, SUN, MON, '2026-12-29'].map((d) => done('g', d)));
  assert.deepEqual(weekStats([gym], over, MON, '2026-12-29'), { done: 3, due: 3 });
  assert.deepEqual(streaks(gym, over, '2026-12-29'), { current: 1, best: 1, unit: 'week' });
});

test('a weekly habit created late in the week only asks for the days left', () => {
  const late = habit('g', '2026-12-31', { type: 'weekly', timesPerWeek: 4 });
  assert.equal(weekQuota(late, indexLogs([]), MON).target, 2);
});

test('month counts daily items to date and the weeks that belong to it', () => {
  const index = indexLogs([done('a', SAT), done('a', SUN)]);
  assert.deepEqual(monthStats([habit('a')], index, MON, MON), { done: 2, due: 3 });
  const gym = habit('g', '2026-12-01', { type: 'weekly', timesPerWeek: 2 });
  assert.equal(monthStats([gym], indexLogs([]), MON, MON).due, 10); // five weeks, starting with Nov 28 – Dec 4
});

test('percent never rounds an unfinished day up to 100', () => {
  assert.equal(percent({ done: 199, due: 200 }), 99);
  assert.equal(percent({ done: 0, due: 0 }), null);
});

test('30-day rate ignores an unfinished today', () => {
  const index = indexLogs([done('a', SAT), done('a', SUN)]);
  assert.equal(recentRate(habit('a'), index, MON), 100);
});

test('dated targets keep their old value for earlier dates', () => {
  const history = [{ from: SAT, pct: 80 }, { from: MON, pct: 60 }];
  assert.equal(valueOn(history, SUN), 80);
  assert.equal(valueOn(history, MON), 60);
});

test('acceptance: a backup round-trips every record', () => {
  const data = starterData(MON);
  data.logs = [done('starter-1', MON)];
  const parsed = parseBackup(JSON.stringify(buildBackup(data)));
  for (const key of ['habits', 'categories', 'logs', 'settings']) assert.deepEqual(parsed[key], data[key], key);
});

test('damaged or foreign files are rejected with a readable message', () => {
  assert.throws(() => parseBackup('nope'), BackupError);
  assert.throws(() => parseBackup('{"app":"other"}'), /not a Cadence backup/);
  const bad = buildBackup(starterData(MON));
  bad.logs = [{ habitId: 'x', date: '2026-13-40', status: 'done' }];
  assert.throws(() => parseBackup(JSON.stringify(bad)), /"logs"/);
  assert.throws(() => parseBackup(JSON.stringify({ ...buildBackup(starterData(MON)), schemaVersion: 2 })), /newer version/);
});

test('CSV export neutralises spreadsheet formulas and quotes commas', () => {
  const data = starterData(MON);
  data.habits[0].name = '=HYPERLINK("x"),y';
  data.logs = [done('starter-1', MON)];
  const row = historyCsv(data).split('\r\n')[1];
  assert.equal(row, `${MON},"'=HYPERLINK(""x""),y",Morning,done`);
});
