// Percentages and streaks. Pure functions: (habits, log index, date) -> numbers.
import { addDays, monthEnd, monthStart, weekDays, weekInfo, weekStart } from './dates.js';
import { currentRule, isDue, isWeeklyDay, ruleOn } from './habit.js';

export const logKey = (habitId, date) => `${habitId}|${date}`;

/** Map of "habitId|date" -> 'done' | 'skipped' */
export function indexLogs(logs) {
  return new Map(logs.map((log) => [logKey(log.habitId, log.date), log.status]));
}

export function dayStats(habits, index, date) {
  let done = 0;
  let due = 0;
  for (const habit of habits) {
    if (!isDue(habit, date)) continue;
    const status = index.get(logKey(habit.id, date));
    if (status === 'skipped') continue;
    due += 1;
    if (status === 'done') done += 1;
  }
  return { done, due };
}

/** One "N times a week" habit inside one week. Null when it has no such day that week. */
export function weekQuota(habit, index, date) {
  const days = weekDays(date).filter((d) => isWeeklyDay(habit, d));
  if (days.length === 0) return null;
  let available = 0;
  let done = 0;
  for (const day of days) {
    const status = index.get(logKey(habit.id, day));
    if (status === 'skipped') continue;
    available += 1;
    if (status === 'done') done += 1;
  }
  const target = Math.min(ruleOn(habit, days[days.length - 1]).timesPerWeek, available);
  return { done, target, credited: Math.min(done, target) };
}

function addQuotas(total, habits, index, date) {
  for (const habit of habits) {
    const quota = weekQuota(habit, index, date);
    if (!quota) continue;
    total.done += quota.credited;
    total.due += quota.target;
  }
}

/** Week so far: daily items up to today, plus each weekly habit's quota for that week. */
export function weekStats(habits, index, date, today) {
  const total = { done: 0, due: 0 };
  if (weekStart(date) > today) return total;
  for (const day of weekDays(date)) {
    if (day > today) break;
    const stats = dayStats(habits, index, day);
    total.done += stats.done;
    total.due += stats.due;
  }
  addQuotas(total, habits, index, date);
  return total;
}

/** Month so far. Weekly habits count in the month that owns the week (see weekInfo). */
export function monthStats(habits, index, date, today) {
  const total = { done: 0, due: 0 };
  const end = monthEnd(date);
  for (let day = monthStart(date); day <= end && day <= today; day = addDays(day, 1)) {
    const stats = dayStats(habits, index, day);
    total.done += stats.done;
    total.due += stats.due;
  }
  const month = date.slice(0, 7);
  for (let week = weekStart(monthStart(date)); week <= end && week <= today; week = addDays(week, 7)) {
    if (weekInfo(week).month === month) addQuotas(total, habits, index, week);
  }
  return total;
}

/** Whole percent, or null when nothing was required. Never rounds up to 100. */
export function percent({ done, due }) {
  if (!due) return null;
  return done >= due ? 100 : Math.min(99, Math.round((done / due) * 100));
}

/**
 * Current and best streak. Days (or weeks) that require nothing are ignored, and an
 * unfinished today (or this week) does not break a streak.
 */
export function streaks(habit, index, today) {
  const weekly = currentRule(habit, today).type === 'weekly';
  let run = 0;
  let best = 0;
  const hit = () => {
    run += 1;
    if (run > best) best = run;
  };

  if (weekly) {
    const thisWeek = weekStart(today);
    for (let week = weekStart(habit.createdOn); week <= thisWeek; week = addDays(week, 7)) {
      const quota = weekQuota(habit, index, week);
      if (!quota || quota.target === 0) continue;
      if (quota.done >= quota.target) hit();
      else if (week !== thisWeek) run = 0;
    }
  } else {
    for (let day = habit.createdOn; day <= today; day = addDays(day, 1)) {
      if (!isDue(habit, day)) continue;
      const status = index.get(logKey(habit.id, day));
      if (status === 'skipped') continue;
      if (status === 'done') hit();
      else if (day !== today) run = 0;
    }
  }
  return { current: run, best, unit: weekly ? 'week' : 'day' };
}

/** Success over the last 30 days (last 4 weeks for weekly habits). */
export function recentRate(habit, index, today) {
  const total = { done: 0, due: 0 };
  if (currentRule(habit, today).type === 'weekly') {
    const thisWeek = weekStart(today);
    for (let i = 3; i >= 0; i -= 1) {
      const week = addDays(thisWeek, -7 * i);
      const quota = weekQuota(habit, index, week);
      if (!quota || !quota.target) continue;
      if (week === thisWeek && quota.done < quota.target) continue;
      total.done += quota.credited;
      total.due += quota.target;
    }
  } else {
    for (let day = addDays(today, -29); day <= today; day = addDays(day, 1)) {
      if (!isDue(habit, day)) continue;
      const status = index.get(logKey(habit.id, day));
      if (status === 'skipped' || (day === today && status !== 'done')) continue;
      total.due += 1;
      if (status === 'done') total.done += 1;
    }
  }
  return percent(total);
}
