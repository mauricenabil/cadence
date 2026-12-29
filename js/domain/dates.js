// Calendar days are 'YYYY-MM-DD' strings in local time.
// All arithmetic runs in UTC so daylight-saving changes never shift or skip a day.

const DAY_MS = 86_400_000;
const pad = (n) => String(n).padStart(2, '0');

export const toKey = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

export function parts(key) {
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d };
}

function toUtc(key) {
  const { y, m, d } = parts(key);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms) {
  const t = new Date(ms);
  return toKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export function isDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && fromUtc(toUtc(value)) === value;
}

export const addDays = (key, n) => fromUtc(toUtc(key) + n * DAY_MS);

/** 0 = Sunday … 6 = Saturday */
export const weekday = (key) => new Date(toUtc(key)).getUTCDay();

/** Weeks start on Saturday. */
export const weekStart = (key) => addDays(key, -((weekday(key) + 1) % 7));

export function weekDays(key) {
  const start = weekStart(key);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export const monthStart = (key) => `${key.slice(0, 8)}01`;

export function monthEnd(key) {
  const { y, m } = parts(key);
  return fromUtc(Date.UTC(y, m, 0));
}

/**
 * A week that straddles two months belongs to the one holding most of its days
 * (the month of its 4th day). `index` is 1–5 and picks the week colour.
 */
export function weekInfo(key) {
  const anchor = addDays(weekStart(key), 3);
  return { month: anchor.slice(0, 7), index: Math.floor((parts(anchor).d - 1) / 7) + 1 };
}

/** The app's "today": before `dayStartHour` it still counts as yesterday. */
export function logicalToday(now, dayStartHour) {
  const key = toKey(now.getFullYear(), now.getMonth() + 1, now.getDate());
  return now.getHours() < dayStartHour ? addDays(key, -1) : key;
}

export function formatDate(key, options) {
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(toUtc(key));
}
