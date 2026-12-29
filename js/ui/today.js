// The first screen: tick today's habits and see day, week and month at a glance.
import { addDays, formatDate, monthEnd, weekDays, weekInfo, weekday } from '../domain/dates.js';
import { isActive, isDue, isWeeklyDay, ruleOn, valueOn } from '../domain/habit.js';
import { dayStats, monthStats, percent, streaks, weekQuota, weekStats } from '../domain/stats.js';
import * as store from '../store.js';
import { button, h, icon, iconButton } from './dom.js';

const RADIUS = 42;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const previous = new Map(); // last drawn values, so a change animates from where it was

/** Draws at the previous value, then lets CSS move it to the new one. */
function animate(key, value, apply) {
  apply(previous.get(key) ?? value);
  if (previous.has(key) && previous.get(key) !== value) {
    requestAnimationFrame(() => requestAnimationFrame(() => apply(value)));
  }
  previous.set(key, value);
}

const weekColor = (date) => `var(--week-${weekInfo(date).index})`;

function ring({ key, title, stats, color, note }) {
  const pct = percent(stats);
  const arc = h('svg:circle', {
    cx: 50, cy: 50, r: RADIUS, class: 'ring-arc', 'stroke-dasharray': CIRCUMFERENCE,
    transform: 'rotate(-90 50 50)',
  });
  arc.style.setProperty('stroke', color);
  animate(key, pct ?? 0, (v) => {
    arc.style.setProperty('stroke-dashoffset', String(CIRCUMFERENCE * (1 - v / 100)));
    arc.style.setProperty('opacity', v > 0 ? '1' : '0');
  });
  return h(
    'figure',
    { class: 'ring', 'aria-label': `${title}: ${pct === null ? 'nothing scheduled' : `${pct} percent`}` },
    h(
      'div',
      { class: 'ring-graphic' },
      h('svg:svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' }, h('svg:circle', { cx: 50, cy: 50, r: RADIUS, class: 'ring-track' }), arc),
      h('span', { class: 'ring-value' }, pct === null ? '–' : `${pct}%`),
    ),
    h('figcaption', {}, h('strong', {}, title), h('span', {}, note ?? (stats.due ? `${stats.done} of ${stats.due}` : 'Nothing due'))),
  );
}

function weekStrip(ui) {
  const { habits, index, today } = store.state;
  const info = weekInfo(ui.selected);
  const month = formatDate(`${info.month}-01`, { month: 'long' });
  return h(
    'section',
    { class: 'week-strip', style: { '--week': weekColor(ui.selected) }, 'aria-label': `Week ${info.index} of ${month}` },
    weekDays(ui.selected).map((date) => {
      const future = date > today;
      const stats = future ? { done: 0, due: 0 } : dayStats(habits, index, date);
      const pct = percent(stats);
      const fill = h('span', { class: 'tube-fill' });
      animate(`tube-${date}`, pct ?? 0, (v) => fill.style.setProperty('height', `${v}%`));
      const classes = ['day', date === ui.selected && 'is-selected', date === today && 'is-today', weekday(date) === 5 && 'is-friday']
        .filter(Boolean)
        .join(' ');
      return h(
        'button',
        {
          type: 'button', class: classes, disabled: future, dataset: { key: `day-${date}` },
          'aria-current': date === ui.selected ? 'date' : undefined,
          'aria-label': `${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${pct === null ? '' : `, ${pct} percent`}`,
          onClick: () => ui.select(date),
        },
        h('span', { class: 'day-name' }, date === today ? 'Today' : formatDate(date, { weekday: 'short' })),
        h('span', { class: 'tube' }, fill, h('span', { class: 'tube-value' }, pct === null ? '' : `${pct}%`)),
        h('span', { class: 'day-number' }, formatDate(date, { day: 'numeric' })),
      );
    }),
  );
}

function habitRow(habit, ui) {
  const { index, today, settings, categories } = store.state;
  const date = ui.selected;
  const status = store.statusOf(habit.id, date);
  const category = categories.find((c) => c.id === habit.categoryId);
  const streak = streaks(habit, index, today);
  const weekly = ruleOn(habit, date).type === 'weekly';
  const quota = weekly ? weekQuota(habit, index, date) : null;
  const skipped = status === 'skipped';

  const check = h('input', {
    type: 'checkbox', class: 'check', checked: status === 'done', dataset: { key: `check-${habit.id}` },
    onChange: (event) => store.setStatus(habit.id, date, event.target.checked ? 'done' : null),
  });

  return h(
    'li',
    { class: `row ${status === 'done' ? 'is-done' : ''} ${skipped ? 'is-skipped' : ''}`, style: { '--category': category?.color ?? 'var(--muted)' } },
    h(
      'label',
      { class: 'row-main' },
      check,
      h('span', { class: 'tile', 'aria-hidden': 'true' }, habit.icon),
      h(
        'span',
        { class: 'row-text' },
        h('span', { class: 'row-name', dir: 'auto' }, habit.name),
        h(
          'span',
          { class: 'row-meta' },
          h('span', { class: 'dot', 'aria-hidden': 'true' }),
          h('span', {}, category?.name ?? 'No category'),
          quota ? h('span', { class: 'quota' }, `${quota.done} of ${quota.target} this week`) : null,
          skipped ? h('span', { class: 'chip' }, 'Skipped') : null,
        ),
      ),
    ),
    h(
      'span',
      { class: `streak ${streak.current ? '' : 'is-zero'}`, title: `Current streak: ${streak.current} ${streak.unit}${streak.current === 1 ? '' : 's'}` },
      icon('flame', 14),
      `${streak.current}${streak.unit === 'week' ? 'w' : 'd'}`,
    ),
    settings.showSkip
      ? iconButton('circle-slash', skipped ? 'Undo skip' : 'Skip for this day (keeps the streak)', () =>
          store.setStatus(habit.id, date, skipped ? null : 'skipped'), { key: `skip-${habit.id}`, pressed: skipped, className: 'skip' })
      : null,
  );
}

function checklist(ui) {
  const { habits, index, today, settings } = store.state;
  const date = ui.selected;
  const active = habits.filter((habit) => isActive(habit, date));
  const scheduled = active.filter((habit) => isDue(habit, date) || isWeeklyDay(habit, date));
  const resting = active.filter((habit) => !scheduled.includes(habit));
  const stats = dayStats(habits, index, date);
  const open = scheduled.filter((habit) => !store.statusOf(habit.id, date));
  const skipped = scheduled.filter((habit) => store.statusOf(habit.id, date) === 'skipped');

  if (active.length === 0) {
    const firstDay = habits.map((habit) => habit.createdOn).sort()[0];
    return h(
      'section',
      { class: 'panel empty' },
      firstDay && date < firstDay
        ? [
            h('p', {}, `Tracking started on ${formatDate(firstDay, { month: 'long', day: 'numeric' })}. Earlier days have no habits.`),
            button('Go to today', () => ui.select(today), { kind: 'primary' }),
          ]
        : [h('p', {}, 'No habits for this day yet.'), button('Add a habit', () => ui.addHabit(), { kind: 'primary', iconName: 'plus' })],
    );
  }

  let dayOff = null;
  if (settings.showSkip && open.length) {
    dayOff = button('Day off', () => store.setStatusMany(open.map((x) => x.id), date, 'skipped'), {
      key: 'day-off', title: 'Skip everything not done yet. Streaks stay safe.',
    });
  } else if (settings.showSkip && skipped.length) {
    dayOff = button('Undo skips', () => store.setStatusMany(skipped.map((x) => x.id), date, null), { key: 'day-off' });
  }

  return h(
    'section',
    { class: 'panel checklist', style: { '--week': weekColor(date) } },
    h(
      'header',
      { class: 'panel-head' },
      h('h2', {}, stats.due && stats.done === stats.due ? 'All done' : 'Habits'),
      h('span', { class: 'count' }, stats.due ? `${stats.done} of ${stats.due} done` : ''),
      dayOff,
    ),
    h('ul', { class: 'rows' }, scheduled.map((habit) => habitRow(habit, ui))),
    resting.length
      ? h(
          'p',
          { class: 'resting' },
          `Not scheduled on ${formatDate(date, { weekday: 'long' })}: `,
          h('span', { dir: 'auto' }, resting.map((x) => x.name).join(', ')),
        )
      : null,
  );
}

function summary(ui) {
  const { habits, index, today, settings } = store.state;
  const date = ui.selected;
  const color = weekColor(date);
  const month = monthStats(habits, index, date, today);
  const goalDate = monthEnd(date) < today ? monthEnd(date) : today;
  const goal = valueOn(settings.monthlyGoal, goalDate);
  const monthPct = percent(month);
  const monthColor =
    monthPct === null ? 'var(--muted)' : monthPct >= goal ? 'var(--good)' : monthPct >= 50 ? 'var(--warn)' : 'var(--low)';
  const isToday = date === today;
  const thisWeek = weekDays(today).includes(date);

  return h(
    'section',
    { class: 'panel rings' },
    ring({ key: 'day', title: isToday ? 'Today' : formatDate(date, { weekday: 'short' }), stats: dayStats(habits, index, date), color }),
    ring({ key: 'week', title: thisWeek ? 'This week' : `Week ${weekInfo(date).index}`, stats: weekStats(habits, index, date, today), color }),
    ring({
      key: 'month', title: formatDate(date, { month: 'long' }), stats: month, color: monthColor,
      note: monthPct !== null && monthPct >= goal ? `Goal ${goal}% reached` : `Goal ${goal}%`,
    }),
  );
}

function categoryBars(ui) {
  const { habits, index, categories } = store.state;
  const date = ui.selected;
  const groups = [...categories, { id: '', name: 'No category', color: '#9ca2c6' }]
    .map((category) => ({ category, stats: dayStats(habits.filter((x) => x.categoryId === category.id), index, date) }))
    .filter((group) => group.stats.due > 0);
  if (!groups.length) return null;
  return h(
    'section',
    { class: 'panel bars' },
    h('h2', {}, 'By category'),
    h(
      'ul',
      {},
      groups.map(({ category, stats }) => {
        const fill = h('span', { class: 'bar-fill' });
        fill.style.setProperty('background', category.color);
        animate(`bar-${category.id}`, percent(stats), (v) => fill.style.setProperty('width', `${v}%`));
        return h(
          'li',
          { title: `${category.name}: ${stats.done} of ${stats.due}` },
          h('span', { class: 'bar-label', dir: 'auto' }, category.name),
          h('span', { class: 'bar-track' }, fill),
          h('span', { class: 'bar-value' }, `${stats.done}/${stats.due}`),
        );
      }),
    ),
  );
}

function header(ui) {
  const { today } = store.state;
  const date = ui.selected;
  const title =
    date === today ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : formatDate(date, { weekday: 'long' });
  const picker = h('input', {
    type: 'date', class: 'date-input', value: date, max: today, 'aria-label': 'Choose a day', dataset: { key: 'date' },
    onChange: (event) => {
      // Half-typed years arrive as 0002, 0020…; wait for a real one.
      const value = event.target.value;
      if (value >= '2000-01-01') ui.select(value);
    },
  });
  return h(
    'header',
    { class: 'page-head' },
    h('div', {}, h('h1', {}, title), h('p', {}, formatDate(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))),
    h(
      'div',
      { class: 'date-nav' },
      date === today ? null : button('Back to today', () => ui.select(today), { key: 'back-today' }),
      iconButton('chevron-left', 'Previous day', () => ui.select(addDays(date, -1)), { key: 'prev' }),
      picker,
      iconButton('chevron-right', 'Next day', () => ui.select(addDays(date, 1)), { key: 'next', disabled: date >= today }),
    ),
  );
}

export function todayView(ui) {
  return [
    header(ui),
    weekStrip(ui),
    h('div', { class: 'today-grid' }, checklist(ui), h('aside', { class: 'side' }, summary(ui), categoryBars(ui))),
  ];
}
