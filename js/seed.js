// Starter content for a new installation. Everything here can be edited or deleted in the app.
import { defaultSettings } from './domain/transfer.js';

export const CATEGORY_COLORS = ['#e76624', '#338ced', '#0aac23', '#9887ef', '#d28e05', '#e24d8b', '#00a888', '#eb6263'];

const CATEGORIES = [
  ['morning', 'Morning', 0],
  ['work', 'Work', 1],
  ['health', 'Health', 2],
  ['study', 'Study', 3],
  ['sleep', 'Sleep', 4],
  ['mind', 'Mind', 5],
];

const daily = { type: 'daily', days: [], timesPerWeek: 3 };
const onDays = (...days) => ({ type: 'days', days, timesPerWeek: 3 });
const perWeek = (timesPerWeek) => ({ type: 'weekly', days: [], timesPerWeek });

const HABITS = [
  ['Wake up at 7:00', '⏰', 'morning', daily],
  ['Make the bed', '🛏️', 'morning', daily],
  ['Brush teeth', '🪥', 'morning', daily],
  ['Start first work session', '🚀', 'work', daily],
  ['Coding practice', '💻', 'work', daily],
  ['Video editing', '🎬', 'work', perWeek(3)],
  ['Study session', '📚', 'study', onDays(6, 0, 1, 2, 3, 4)],
  ['Exercise 20 minutes', '🏃', 'health', perWeek(3)],
  ['Read 10 pages', '📖', 'mind', daily],
  ['Weekly review', '🧭', 'mind', onDays(5)],
  ['No phone in bed', '📵', 'sleep', daily],
  ['In bed by 10 PM', '🌙', 'sleep', daily],
];

export function starterData(today, { withHabits = true } = {}) {
  return {
    categories: CATEGORIES.map(([id, name, color], order) => ({ id, name, color: CATEGORY_COLORS[color], order })),
    habits: withHabits
      ? HABITS.map(([name, icon, categoryId, rule], order) => ({
          id: `starter-${order + 1}`,
          name,
          icon,
          categoryId,
          order,
          createdOn: today,
          rules: [{ ...rule, from: today, successPct: null }],
          pauses: [],
          archivedOn: null,
        }))
      : [],
    logs: [],
    days: [],
    drinks: [],
    intake: [],
    reviews: [],
    rewards: [],
    settings: defaultSettings(today),
  };
}
