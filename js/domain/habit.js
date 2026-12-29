// What a habit requires on a given date, and the changes a user can make to it.
// Rule: nothing done to a habit today may change what was required on an earlier day.
import { addDays, weekday } from './dates.js';

export const WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5]; // Saturday first
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The schedule rule in force on `date`, or null before the habit existed. */
export function ruleOn(habit, date) {
  if (date < habit.createdOn) return null;
  let found = habit.rules[0];
  for (const rule of habit.rules) if (rule.from <= date && rule.from >= found.from) found = rule;
  return found;
}

export const currentRule = (habit, today) => ruleOn(habit, today) ?? habit.rules[habit.rules.length - 1];

export const isPaused = (habit, date) =>
  habit.pauses.some((p) => date >= p.from && (p.to === null || date <= p.to));

/** Exists on this date and is neither paused nor archived. */
export function isActive(habit, date) {
  if (date < habit.createdOn) return false;
  if (habit.archivedOn && date >= habit.archivedOn) return false;
  return !isPaused(habit, date);
}

/** Counted in this day's percentage (every-day and specific-day habits). */
export function isDue(habit, date) {
  if (!isActive(habit, date)) return false;
  const rule = ruleOn(habit, date);
  return rule.type === 'daily' || (rule.type === 'days' && rule.days.includes(weekday(date)));
}

/** A day on which an "N times a week" habit can be done. */
export const isWeeklyDay = (habit, date) => isActive(habit, date) && ruleOn(habit, date).type === 'weekly';

export function describeRule(rule) {
  if (rule.type === 'daily') return 'Every day';
  if (rule.type === 'weekly') return `${rule.timesPerWeek}× a week`;
  return WEEK_ORDER.filter((d) => rule.days.includes(d)).map((d) => DAY_NAMES[d]).join(', ');
}

/** Value of a dated setting such as a target percentage. `history` is sorted by `from`. */
export function valueOn(history, date) {
  let value = history[0].pct;
  for (const entry of history) if (entry.from <= date) value = entry.pct;
  return value;
}

export function setValueFrom(history, pct, from) {
  return [...history.filter((e) => e.from < from), { from, pct }];
}

/** Schedule and target changes apply from today; earlier rules stay as they were. */
export function withRule(habit, rule, today) {
  const from = today > habit.createdOn ? today : habit.createdOn;
  return { ...habit, rules: [...habit.rules.filter((r) => r.from < from), { ...rule, from }] };
}

export const hasOpenPause = (habit) => habit.pauses.some((p) => p.to === null);

export function pause(habit, today) {
  if (hasOpenPause(habit)) return habit;
  return { ...habit, pauses: [...habit.pauses, { from: today, to: null }] };
}

export function resume(habit, today) {
  const yesterday = addDays(today, -1);
  const pauses = habit.pauses
    .map((p) => (p.to === null ? { ...p, to: yesterday } : p))
    .filter((p) => p.from <= p.to);
  return { ...habit, pauses };
}

export function archive(habit, today) {
  return habit.archivedOn ? habit : { ...habit, archivedOn: today };
}

/** The archived stretch is kept as a pause, so it never turns into "missed" days. */
export function restore(habit, today) {
  if (!habit.archivedOn) return habit;
  const resumed = resume(habit, today);
  const yesterday = addDays(today, -1);
  const pauses =
    habit.archivedOn <= yesterday
      ? [...resumed.pauses, { from: habit.archivedOn, to: yesterday }]
      : resumed.pauses;
  return { ...resumed, pauses, archivedOn: null };
}
