// Forms for adding, editing and deleting habits and categories.
import { currentRule, WEEK_ORDER } from '../domain/habit.js';
import { CATEGORY_COLORS } from '../seed.js';
import * as store from '../store.js';
import { button, confirmDialog, dialogActions, h, openDialog, toast } from './dom.js';

const EMOJI = [
  '⏰', '🛏️', '🪥', '🚿', '☀️', '🌙', '😴', '📵', '💧', '🥗', '🏃', '🏋️', '🚶', '🧘', '💊',
  '📚', '📖', '✍️', '📝', '🎓', '🧠', '💻', '⌨️', '🚀', '🎬', '🎧', '🎯', '📅', '🧭', '🧹',
  '💰', '📞', '🤝', '🕌', '📿', '🌱', '✅',
];
const DAY_LABELS = { 6: 'Sat', 0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri' };

const field = (label, control, hint) =>
  h('label', { class: 'field' }, h('span', {}, label), control, hint ? h('small', {}, hint) : null);

/** A group of radio-like toggle buttons backed by real inputs. */
function choice(type, name, value, label, checked, className = 'pill') {
  return h('label', { class: className }, h('input', { type, name, value: String(value), checked }), h('span', {}, label));
}

export async function habitDialog(habit) {
  const { categories, today, settings } = store.state;
  const rule = habit ? currentRule(habit, today) : { type: 'daily', days: [6, 0, 1, 2, 3, 4], timesPerWeek: 3, successPct: null };
  const defaultTarget = settings.successPct[settings.successPct.length - 1].pct;

  const result = await openDialog(habit ? 'Edit habit' : 'New habit', (close) => {
    const name = h('input', { type: 'text', maxlength: 60, required: true, dir: 'auto', value: habit?.name ?? '', autocomplete: 'off', placeholder: 'For example: Read 10 pages' });
    let chosenIcon = habit?.icon ?? '✅';
    const custom = h('input', { type: 'text', maxlength: 8, class: 'emoji-custom', 'aria-label': 'Or type any emoji', placeholder: 'Other', value: EMOJI.includes(chosenIcon) ? '' : chosenIcon });
    const grid = h(
      'div',
      { class: 'emoji-grid', role: 'radiogroup', 'aria-label': 'Icon' },
      EMOJI.map((emoji) => choice('radio', 'icon', emoji, emoji, emoji === chosenIcon, 'emoji')),
    );
    grid.addEventListener('change', (event) => {
      chosenIcon = event.target.value;
      custom.value = '';
    });
    custom.addEventListener('input', () => {
      const typed = custom.value.trim();
      if (!typed) return;
      chosenIcon = typed;
      grid.querySelectorAll('input').forEach((input) => (input.checked = false));
    });

    const category = h(
      'select',
      {},
      categories.map((c) => h('option', { value: c.id }, c.name)),
      h('option', { value: '' }, 'No category'),
    );
    category.value = habit ? habit.categoryId : (categories[0]?.id ?? '');

    const days = h('div', { class: 'pills' }, WEEK_ORDER.map((d) => choice('checkbox', 'days', d, DAY_LABELS[d], rule.days.includes(d))));
    const times = h('input', { type: 'number', min: 1, max: 7, step: 1, value: rule.timesPerWeek, class: 'short' });
    const daysField = h('div', { class: 'field' }, h('span', {}, 'On these days'), days);
    const timesField = field('Times a week', times, 'Any days you like. Counts in the week, not in a single day.');
    const types = h(
      'div',
      { class: 'pills', role: 'radiogroup', 'aria-label': 'Schedule' },
      choice('radio', 'type', 'daily', 'Every day', rule.type === 'daily'),
      choice('radio', 'type', 'days', 'Certain days', rule.type === 'days'),
      choice('radio', 'type', 'weekly', 'Times a week', rule.type === 'weekly'),
    );
    const selectedType = () => types.querySelector('input:checked').value;
    const sync = () => {
      daysField.hidden = selectedType() !== 'days';
      timesField.hidden = selectedType() !== 'weekly';
    };
    types.addEventListener('change', sync);

    const target = h('input', { type: 'number', min: 1, max: 100, step: 1, class: 'short', placeholder: `${defaultTarget}`, value: rule.successPct ?? '' });
    const error = h('p', { class: 'form-error', role: 'alert' });

    const form = h(
      'form',
      {
        novalidate: true,
        onSubmit: (event) => {
          event.preventDefault();
          const type = selectedType();
          const picked = [...days.querySelectorAll('input:checked')].map((input) => Number(input.value));
          const perWeek = Number(times.value);
          const goal = target.value === '' ? null : Number(target.value);
          const problem = !name.value.trim()
            ? 'Give the habit a name.'
            : type === 'days' && picked.length === 0
              ? 'Pick at least one day.'
              : type === 'weekly' && !(Number.isInteger(perWeek) && perWeek >= 1 && perWeek <= 7)
                ? 'Times a week must be a whole number from 1 to 7.'
                : goal !== null && !(Number.isInteger(goal) && goal >= 1 && goal <= 100)
                  ? 'Target must be a whole number from 1 to 100, or left empty.'
                  : '';
          if (problem) {
            error.textContent = problem;
            return;
          }
          close({
            name: name.value.trim(),
            icon: chosenIcon,
            categoryId: category.value,
            rule: {
              type,
              days: type === 'days' ? picked : [],
              timesPerWeek: type === 'weekly' ? perWeek : rule.timesPerWeek,
              successPct: goal,
            },
          });
        },
      },
      field('Name', name),
      h('div', { class: 'field' }, h('span', {}, 'Icon'), grid, custom),
      field('Category', category),
      h('div', { class: 'field' }, h('span', {}, 'Schedule'), types),
      daysField,
      timesField,
      field('Success target (%)', target, `Leave empty to use your default (${defaultTarget}%).`),
      habit ? h('p', { class: 'note' }, 'A new schedule or target applies from today. Past days keep their results.') : null,
      error,
      dialogActions(button('Cancel', () => close(null)), h('button', { type: 'submit', class: 'btn btn-primary' }, habit ? 'Save habit' : 'Add habit')),
    );
    sync();
    return form;
  });

  if (!result) return;
  if (habit) await store.editHabit(habit.id, result);
  else await store.addHabit(result);
  toast(habit ? 'Habit saved' : 'Habit added');
}

export async function deleteHabitFlow(habit) {
  if (store.canDeleteCleanly(habit)) {
    const ok = await confirmDialog({ title: `Delete “${habit.name}”?`, message: 'It has no history yet, so nothing else changes.', confirmLabel: 'Delete habit', danger: true });
    if (!ok) return;
  } else {
    const choiceMade = await openDialog(`Delete “${habit.name}”?`, (close) => {
      const forever = button('Delete forever', () => close('delete'), { kind: 'danger', disabled: true });
      const confirm = h('input', {
        type: 'text', autocomplete: 'off', placeholder: 'DELETE',
        onInput: (event) => (forever.disabled = event.target.value.trim().toUpperCase() !== 'DELETE'),
      });
      return [
        h('p', {}, habit.archivedOn
          ? 'It is already archived, so it stays out of your way and keeps its history.'
          : 'Archiving hides it from today on and keeps all of its history. You can restore it any time.'),
        h('p', { class: 'note' }, 'Deleting forever removes every check for this habit and changes your past percentages.'),
        field('To delete forever, type DELETE', confirm),
        dialogActions(
          button('Cancel', () => close(null)),
          forever,
          habit.archivedOn ? null : button('Archive instead', () => close('archive'), { kind: 'primary' }),
        ),
      ];
    });
    if (choiceMade === 'archive') {
      await store.archiveHabit(habit.id);
      toast(`Archived “${habit.name}”`, { actionLabel: 'Undo', onAction: () => store.restoreHabit(habit.id) });
    }
    if (choiceMade !== 'delete') return;
  }
  const undo = await store.deleteHabit(habit.id);
  toast(`Deleted “${habit.name}”`, { actionLabel: 'Undo', onAction: undo });
}

export async function categoryDialog(category) {
  const result = await openDialog(category ? 'Edit category' : 'New category', (close) => {
    const name = h('input', { type: 'text', maxlength: 30, dir: 'auto', value: category?.name ?? '', autocomplete: 'off' });
    const used = store.state.categories.map((c) => c.color);
    const initial = category?.color ?? CATEGORY_COLORS.find((c) => !used.includes(c)) ?? CATEGORY_COLORS[0];
    const colors = h(
      'div',
      { class: 'swatches', role: 'radiogroup', 'aria-label': 'Color' },
      CATEGORY_COLORS.map((color, i) => {
        const swatch = choice('radio', 'color', color, '', color === initial, 'swatch');
        swatch.style.setProperty('--swatch', color);
        swatch.querySelector('input').setAttribute('aria-label', `Color ${i + 1}`);
        return swatch;
      }),
    );
    const error = h('p', { class: 'form-error', role: 'alert' });
    return h(
      'form',
      {
        onSubmit: (event) => {
          event.preventDefault();
          if (!name.value.trim()) {
            error.textContent = 'Give the category a name.';
            return;
          }
          close({ id: category?.id, name: name.value.trim(), color: colors.querySelector('input:checked')?.value ?? initial });
        },
      },
      field('Name', name),
      h('div', { class: 'field' }, h('span', {}, 'Color'), colors),
      error,
      dialogActions(button('Cancel', () => close(null)), h('button', { type: 'submit', class: 'btn btn-primary' }, category ? 'Save category' : 'Add category')),
    );
  });
  if (!result) return;
  await store.saveCategory(result);
  toast(category ? 'Category saved' : 'Category added');
}

export async function deleteCategoryFlow(category) {
  const count = store.state.habits.filter((x) => x.categoryId === category.id).length;
  const moveTo = await openDialog(`Delete “${category.name}”?`, (close) => {
    const select = h(
      'select',
      {},
      h('option', { value: '' }, 'No category'),
      store.state.categories.filter((c) => c.id !== category.id).map((c) => h('option', { value: c.id }, c.name)),
    );
    return [
      h('p', {}, count ? `${count} ${count === 1 ? 'habit uses' : 'habits use'} this category. Their history is not affected.` : 'No habit uses this category.'),
      count ? field('Move them to', select) : null,
      dialogActions(button('Cancel', () => close(null)), button('Delete category', () => close(select.value), { kind: 'danger' })),
    ];
  });
  if (moveTo === null) return;
  await store.deleteCategory(category.id, moveTo);
  toast(`Deleted category “${category.name}”`);
}
