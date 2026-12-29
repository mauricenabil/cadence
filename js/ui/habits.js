// Manage habits (add, edit, order, pause, archive, delete) and categories.
import { formatDate } from '../domain/dates.js';
import { currentRule, describeRule, hasOpenPause, valueOn } from '../domain/habit.js';
import { recentRate, streaks } from '../domain/stats.js';
import * as store from '../store.js';
import { categoryDialog, deleteCategoryFlow, deleteHabitFlow, habitDialog } from './dialogs.js';
import { button, h, iconButton, toast } from './dom.js';

const shortDate = (date) => formatDate(date, { month: 'short', day: 'numeric' });

function nameCell(habit, extra) {
  const category = store.state.categories.find((c) => c.id === habit.categoryId);
  return h(
    'td',
    {},
    h(
      'div',
      { class: 'cell-habit', style: { '--category': category?.color ?? 'var(--muted)' } },
      h('span', { class: 'tile', 'aria-hidden': 'true' }, habit.icon),
      h(
        'span',
        { class: 'row-text' },
        h('span', { class: 'row-name', dir: 'auto' }, habit.name),
        h('span', { class: 'row-meta' }, h('span', { class: 'dot' }), category?.name ?? 'No category', extra),
      ),
    ),
  );
}

function activeRow(habit, position, count) {
  const { index, today, settings } = store.state;
  const rule = currentRule(habit, today);
  const streak = streaks(habit, index, today);
  const rate = recentRate(habit, index, today);
  const target = rule.successPct ?? valueOn(settings.successPct, today);
  const paused = hasOpenPause(habit);
  const unit = streak.unit === 'week' ? 'w' : 'd';
  const tone = rate === null ? '' : rate >= target ? 'good' : rate >= 50 ? 'warn' : 'low';
  const pausedSince = paused ? habit.pauses.find((p) => p.to === null).from : null;

  return h(
    'tr',
    { class: paused ? 'is-paused' : '' },
    h(
      'td',
      { class: 'order' },
      iconButton('arrow-up', `Move ${habit.name} up`, () => store.moveHabit(habit.id, -1), { key: `up-${habit.id}`, disabled: position === 0 }),
      iconButton('arrow-down', `Move ${habit.name} down`, () => store.moveHabit(habit.id, 1), { key: `down-${habit.id}`, disabled: position === count - 1 }),
    ),
    nameCell(habit, paused ? h('span', { class: 'chip' }, `Paused since ${shortDate(pausedSince)}`) : null),
    h('td', { class: 'schedule' }, describeRule(rule)),
    h('td', { class: 'num', dataset: { label: 'Streak' } }, `${streak.current}${unit}`),
    h('td', { class: 'num', dataset: { label: 'Best' } }, `${streak.best}${unit}`),
    h('td', { class: `num rate ${tone}`, title: `Target ${target}%`, dataset: { label: '30 days' } }, rate === null ? '–' : `${rate}%`),
    h(
      'td',
      { class: 'actions' },
      iconButton('pencil', `Edit ${habit.name}`, () => habitDialog(habit), { key: `edit-${habit.id}` }),
      paused
        ? iconButton('play', `Resume ${habit.name}`, () => store.resumeHabit(habit.id), { key: `pause-${habit.id}` })
        : iconButton('pause', `Pause ${habit.name}`, () => store.pauseHabit(habit.id), { key: `pause-${habit.id}` }),
      iconButton('archive', `Archive ${habit.name}`, async () => {
        await store.archiveHabit(habit.id);
        toast(`Archived “${habit.name}”`, { actionLabel: 'Undo', onAction: () => store.restoreHabit(habit.id) });
      }, { key: `archive-${habit.id}` }),
      iconButton('trash-2', `Delete ${habit.name}`, () => deleteHabitFlow(habit), { key: `delete-${habit.id}`, className: 'danger' }),
    ),
  );
}

export function habitsView() {
  const { habits, categories } = store.state;
  const active = habits.filter((x) => !x.archivedOn);
  const archived = habits.filter((x) => x.archivedOn);
  const headings = ['Order', 'Habit', 'Schedule', 'Streak', 'Best', 'Last 30 days', 'Actions'];

  return [
    h(
      'header',
      { class: 'page-head' },
      h('div', {}, h('h1', {}, 'Habits'), h('p', {}, `${active.length} in your list${archived.length ? `, ${archived.length} archived` : ''}`)),
      button('Add habit', () => habitDialog(null), { kind: 'primary', iconName: 'plus', key: 'add-habit' }),
    ),
    active.length
      ? h(
          'section',
          { class: 'panel table-wrap' },
          h(
            'table',
            {},
            h('thead', {}, h('tr', {}, headings.map((title, i) => h('th', { scope: 'col', class: i === 0 || i === 6 ? 'quiet' : '' }, title)))),
            h('tbody', {}, active.map((habit, i) => activeRow(habit, i, active.length))),
          ),
        )
      : h('section', { class: 'panel empty' }, h('p', {}, 'No habits yet. Add the first one.')),
    archived.length
      ? h(
          'section',
          { class: 'panel' },
          h('h2', {}, 'Archived'),
          h(
            'ul',
            { class: 'archived' },
            archived.map((habit) =>
              h(
                'li',
                {},
                h('span', { 'aria-hidden': 'true' }, habit.icon),
                h('span', { class: 'row-name', dir: 'auto' }, habit.name),
                h('span', { class: 'muted' }, `Archived ${shortDate(habit.archivedOn)}`),
                button('Restore', () => store.restoreHabit(habit.id), { iconName: 'archive-restore', key: `restore-${habit.id}` }),
                iconButton('trash-2', `Delete ${habit.name}`, () => deleteHabitFlow(habit), { key: `delete-${habit.id}`, className: 'danger' }),
              ),
            ),
          ),
        )
      : null,
    h(
      'section',
      { class: 'panel' },
      h('header', { class: 'panel-head' }, h('h2', {}, 'Categories'), button('Add category', () => categoryDialog(null), { iconName: 'plus', key: 'add-category' })),
      h(
        'ul',
        { class: 'category-list' },
        categories.map((category) =>
          h(
            'li',
            { style: { '--category': category.color } },
            h('span', { class: 'dot' }),
            h('span', { dir: 'auto' }, category.name),
            h('span', { class: 'muted' }, String(habits.filter((x) => x.categoryId === category.id).length)),
            iconButton('pencil', `Edit category ${category.name}`, () => categoryDialog(category), { key: `cat-edit-${category.id}` }),
            iconButton('trash-2', `Delete category ${category.name}`, () => deleteCategoryFlow(category), { key: `cat-del-${category.id}`, className: 'danger' }),
          ),
        ),
      ),
    ),
  ];
}
