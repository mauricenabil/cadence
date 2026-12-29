// Backup file format: build it, check it before trusting it, and export history as CSV.
import { isDateKey } from './dates.js';

export const SCHEMA_VERSION = 1;
export const DATA_STORES = ['habits', 'categories', 'logs', 'days', 'drinks', 'intake', 'reviews', 'rewards'];

export const defaultSettings = (today) => ({
  dayStartHour: 4,
  successPct: [{ from: today, pct: 80 }],
  monthlyGoal: [{ from: today, pct: 80 }],
  showSkip: true,
  weekStart: 'sat',
  // Tells apart "the backup of this data" from a backup made by another installation.
  datasetId: crypto.randomUUID(),
});

export class BackupError extends Error {}

export function buildBackup(data, now = new Date()) {
  return { app: 'cadence', schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString(), ...data };
}

const isText = (v, max = 200) => typeof v === 'string' && v.length > 0 && v.length <= max;
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const isPct = (v) => isInt(v, 1, 100);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isHistory = (v) => Array.isArray(v) && v.length > 0 && v.every((e) => isObject(e) && isDateKey(e.from) && isPct(e.pct));

const isRule = (r) =>
  isObject(r) &&
  isDateKey(r.from) &&
  ['daily', 'days', 'weekly'].includes(r.type) &&
  Array.isArray(r.days) &&
  r.days.every((d) => isInt(d, 0, 6)) &&
  isInt(r.timesPerWeek, 1, 7) &&
  (r.successPct === null || isPct(r.successPct));

const CHECKS = {
  habits: (h) =>
    isText(h.id) && isText(h.name) && isText(h.icon, 16) && typeof h.categoryId === 'string' &&
    Number.isFinite(h.order) && isDateKey(h.createdOn) &&
    Array.isArray(h.rules) && h.rules.length > 0 && h.rules.every(isRule) &&
    Array.isArray(h.pauses) && h.pauses.every((p) => isObject(p) && isDateKey(p.from) && (p.to === null || isDateKey(p.to))) &&
    (h.archivedOn === null || isDateKey(h.archivedOn)),
  categories: (c) => isText(c.id) && isText(c.name) && /^#[0-9a-f]{6}$/i.test(c.color) && Number.isFinite(c.order),
  logs: (l) => isText(l.habitId) && isDateKey(l.date) && (l.status === 'done' || l.status === 'skipped'),
  days: (d) => isDateKey(d.date),
  drinks: (d) => isText(d.id),
  intake: (i) => isText(i.id),
  reviews: (r) => isText(r.period) && isDateKey(r.periodStart),
  rewards: (r) => isText(r.id),
};

/** Parses a backup file. Throws BackupError with a message fit to show the user. */
export function parseBackup(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not a readable backup (invalid JSON).');
  }
  if (!isObject(raw) || raw.app !== 'cadence') throw new BackupError('This is not a Cadence backup file.');
  if (!isInt(raw.schemaVersion, 1, SCHEMA_VERSION)) {
    throw new BackupError('This backup comes from a newer version of Cadence. Update the app, then try again.');
  }
  const data = {};
  for (const store of DATA_STORES) {
    const rows = raw[store] ?? [];
    if (!Array.isArray(rows) || !rows.every((row) => isObject(row) && CHECKS[store](row))) {
      throw new BackupError(`This backup is damaged: the "${store}" section has invalid entries.`);
    }
    data[store] = rows;
  }
  const s = raw.settings;
  if (
    !isObject(s) || !isInt(s.dayStartHour, 0, 6) || !isHistory(s.successPct) ||
    !isHistory(s.monthlyGoal) || typeof s.showSkip !== 'boolean' || !isText(s.datasetId)
  ) {
    throw new BackupError('This backup is damaged: the settings are missing or invalid.');
  }
  data.settings = s;
  data.exportedAt = typeof raw.exportedAt === 'string' ? raw.exportedAt : null;
  return data;
}

export function summarize(data) {
  const dates = data.logs.map((l) => l.date).sort();
  return {
    habits: data.habits.length,
    checks: data.logs.filter((l) => l.status === 'done').length,
    firstDate: dates[0] ?? null,
    lastDate: dates[dates.length - 1] ?? null,
    exportedAt: data.exportedAt ?? null,
  };
}

function csvCell(value) {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // spreadsheets must not run it as a formula
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** One row per recorded check or skip. Starts with a BOM so Excel reads UTF-8. */
export function historyCsv({ habits, categories, logs }) {
  const habitById = new Map(habits.map((h) => [h.id, h]));
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const rows = logs
    .filter((l) => habitById.has(l.habitId))
    .sort((a, b) => a.date.localeCompare(b.date) || habitById.get(a.habitId).order - habitById.get(b.habitId).order)
    .map((l) => {
      const habit = habitById.get(l.habitId);
      return [l.date, habit.name, categoryName.get(habit.categoryId) ?? '', l.status].map(csvCell).join(',');
    });
  return `\uFEFFdate,habit,category,status\r\n${rows.join('\r\n')}\r\n`;
}
