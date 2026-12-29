// The app's state and every change the user can make to it. The database is written
// first and memory follows only after the write commits, so what you see is stored.
import * as db from './db.js';
import { logicalToday } from './domain/dates.js';
import * as rules from './domain/habit.js';
import { indexLogs, logKey } from './domain/stats.js';
import { defaultSettings } from './domain/transfer.js';
import { CATEGORY_COLORS, starterData } from './seed.js';

export const state = {
  habits: [],
  categories: [],
  logs: [],
  index: new Map(),
  settings: null,
  today: '',
  firstRun: false,
};

const listeners = new Set();
const changeListeners = new Set(); // fired only for changes made in this window
const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('cadence') : null;

export const subscribe = (fn) => listeners.add(fn);
export const onLocalChange = (fn) => changeListeners.add(fn);

const emit = () => listeners.forEach((fn) => fn());

// Reads and log writes take turns, so a slow read can never overwrite a newer tick.
let queue = Promise.resolve();
const inOrder = (work) => (queue = queue.then(work, work));

const reload = ({ withLogs = true } = {}) =>
  inOrder(async () => {
    const data = await db.readAll({ withLogs });
    state.habits = data.habits.sort((a, b) => a.order - b.order);
    state.categories = data.categories.sort((a, b) => a.order - b.order);
    if (withLogs) {
      state.logs = data.logs;
      state.index = indexLogs(data.logs);
    }
    state.settings = data.settings;
    state.today = logicalToday(new Date(), state.settings?.dayStartHour ?? 4);
  });

function announce() {
  emit();
  channel?.postMessage('changed');
  changeListeners.forEach((fn) => fn());
}

async function commit(options) {
  await reload(options);
  announce();
}

/** For changes to habits, categories or settings: the history itself is untouched. */
const commitSetup = () => commit({ withLogs: false });

export async function init() {
  await reload();
  if (!state.settings) {
    await db.replaceAll(starterData(state.today));
    await reload();
    state.firstRun = true;
  }
  channel?.addEventListener('message', async () => {
    await reload();
    emit();
  });
}

/** Moves "today" forward when the app is left open past the day-start hour. */
export function refreshToday() {
  const now = logicalToday(new Date(), state.settings.dayStartHour);
  if (now === state.today) return null;
  const previous = state.today;
  state.today = now;
  emit();
  return previous;
}

const habitById = (id) => state.habits.find((h) => h.id === id);
const newId = () => crypto.randomUUID();

/**
 * Sets one day for several habits in one transaction. status: 'done' | 'skipped' | null
 * (clears the day). Future days are refused.
 * Ticking a box is the most frequent action, so memory is patched rather than re-read.
 */
export async function setStatusMany(habitIds, date, status) {
  if (date > state.today || habitIds.length === 0) return;
  const updatedAt = new Date().toISOString();
  const records = status ? habitIds.map((habitId) => ({ habitId, date, status, updatedAt })) : [];
  await inOrder(async () => {
    await db.transaction(['logs'], 'readwrite', (tx) => {
      const logs = tx.objectStore('logs');
      if (status) records.forEach((record) => logs.put(record));
      else habitIds.forEach((habitId) => logs.delete([date, habitId]));
    });
    const touched = new Set(habitIds);
    state.logs = state.logs.filter((log) => log.date !== date || !touched.has(log.habitId)).concat(records);
    for (const habitId of habitIds) {
      if (status) state.index.set(logKey(habitId, date), status);
      else state.index.delete(logKey(habitId, date));
    }
  });
  announce();
}

export const setStatus = (habitId, date, status) => setStatusMany([habitId], date, status);

export const statusOf = (habitId, date) => state.index.get(logKey(habitId, date)) ?? null;

export async function addHabit({ name, icon, categoryId, rule }) {
  const order = state.habits.reduce((max, h) => Math.max(max, h.order), -1) + 1;
  await db.put('habits', {
    id: newId(),
    name,
    icon,
    categoryId,
    order,
    createdOn: state.today,
    rules: [{ ...rule, from: state.today }],
    pauses: [],
    archivedOn: null,
  });
  await commitSetup();
}

export async function editHabit(id, { name, icon, categoryId, rule }) {
  let habit = { ...habitById(id), name, icon, categoryId };
  const current = rules.currentRule(habit, state.today);
  const changed =
    current.type !== rule.type ||
    current.successPct !== rule.successPct ||
    (rule.type === 'weekly' && current.timesPerWeek !== rule.timesPerWeek) ||
    (rule.type === 'days' && [...current.days].sort().join() !== [...rule.days].sort().join());
  if (changed) habit = rules.withRule(habit, rule, state.today);
  await db.put('habits', habit);
  await commitSetup();
}

async function applyToHabit(id, change) {
  await db.put('habits', change(habitById(id), state.today));
  await commitSetup();
}

export const pauseHabit = (id) => applyToHabit(id, rules.pause);
export const resumeHabit = (id) => applyToHabit(id, rules.resume);
export const archiveHabit = (id) => applyToHabit(id, rules.archive);
export const restoreHabit = (id) => applyToHabit(id, rules.restore);

/** Swaps a habit with its neighbour among the habits that are not archived. */
export async function moveHabit(id, step) {
  const visible = state.habits.filter((h) => !h.archivedOn);
  const at = visible.findIndex((h) => h.id === id);
  const other = visible[at + step];
  if (!other) return;
  const habit = visible[at];
  await db.transaction(['habits'], 'readwrite', (tx) => {
    tx.objectStore('habits').put({ ...habit, order: other.order });
    tx.objectStore('habits').put({ ...other, order: habit.order });
  });
  await commitSetup();
}

/** True when deleting cannot change any past percentage. */
export const canDeleteCleanly = (habit) =>
  habit.createdOn === state.today && !state.logs.some((l) => l.habitId === habit.id);

/** Removes a habit and all its history. Returns a function that puts it back. */
export async function deleteHabit(id) {
  const habit = habitById(id);
  const logs = state.logs.filter((l) => l.habitId === id);
  await db.transaction(['habits', 'logs'], 'readwrite', (tx) => {
    tx.objectStore('habits').delete(id);
    for (const log of logs) tx.objectStore('logs').delete([log.date, id]);
  });
  await commit();
  return async () => {
    await db.transaction(['habits', 'logs'], 'readwrite', (tx) => {
      tx.objectStore('habits').put(habit);
      for (const log of logs) tx.objectStore('logs').put(log);
    });
    await commit();
  };
}

export async function saveCategory({ id, name, color }) {
  const existing = state.categories.find((c) => c.id === id);
  const order = existing ? existing.order : state.categories.reduce((max, c) => Math.max(max, c.order), -1) + 1;
  await db.put('categories', { id: id ?? newId(), name, color: color ?? CATEGORY_COLORS[0], order });
  await commitSetup();
}

/** Habits in a deleted category move to `moveTo` ('' means no category). */
export async function deleteCategory(id, moveTo) {
  const affected = state.habits.filter((h) => h.categoryId === id);
  await db.transaction(['categories', 'habits'], 'readwrite', (tx) => {
    tx.objectStore('categories').delete(id);
    for (const habit of affected) tx.objectStore('habits').put({ ...habit, categoryId: moveTo });
  });
  await commitSetup();
}

export async function saveSettings(patch) {
  await db.put('kv', { ...state.settings, ...patch }, 'settings');
  await commitSetup();
}

/** A new target applies from today; earlier days keep the old one. */
export const setTarget = (key, pct) =>
  saveSettings({ [key]: rules.setValueFrom(state.settings[key], pct, state.today) });

export const snapshot = async () => db.readAll();

export async function importData(data) {
  const { exportedAt, ...records } = data;
  await db.replaceAll(records);
  state.firstRun = false;
  await commit();
}

export async function eraseAll({ withStarters }) {
  const fresh = starterData(state.today, { withHabits: withStarters });
  fresh.settings = { ...defaultSettings(state.today), dayStartHour: state.settings.dayStartHour };
  await db.replaceAll(fresh);
  await commit();
}
