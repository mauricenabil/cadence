// Backup file, export and import, preferences, and device status.
import * as backupService from '../backup.js';
import { formatDate, logicalToday } from '../domain/dates.js';
import { valueOn } from '../domain/habit.js';
import { buildBackup, historyCsv, parseBackup, summarize } from '../domain/transfer.js';
import * as store from '../store.js';
import { button, dialogActions, download, h, openDialog, toast } from './dom.js';

const day = (key) => formatDate(key, { year: 'numeric', month: 'short', day: 'numeric' });

export function timeAgo(iso) {
  if (!iso) return 'never';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

export const BACKUP_TEXT = {
  off: ['Not set up', 'Your data lives only inside Chrome until you choose a backup file.'],
  saving: ['Saving…', ''],
  saved: ['On', 'Every change is written to the file.'],
  'needs-permission': ['Paused', 'Chrome needs your permission to write the file again.'],
  blocked: ['Paused', ''],
  error: ['Problem', ''],
  unsupported: ['Not available', 'This browser cannot write to a file. Use Chrome or Edge on a computer, or export by hand.'],
};

async function exportJson() {
  const data = await store.snapshot();
  const today = logicalToday(new Date(), data.settings.dayStartHour);
  download(`cadence-backup-${today}.json`, JSON.stringify(buildBackup(data), null, 2), 'application/json');
}

async function exportCsv() {
  const data = await store.snapshot();
  download(`cadence-history-${store.state.today}.csv`, historyCsv(data), 'text/csv;charset=utf-8');
}

const describe = (info) =>
  `${info.habits} habits and ${info.checks} checks${info.firstDate ? ` from ${day(info.firstDate)} to ${day(info.lastDate)}` : ''}.` +
  `${info.exportedAt ? ` Saved ${timeAgo(info.exportedAt)}.` : ''}`;

async function importFile(file) {
  let data;
  try {
    data = parseBackup(await file.text());
  } catch (error) {
    toast(error.message, { duration: 8000 });
    return;
  }
  const current = summarize(await store.snapshot());
  const ok = await openDialog('Replace your data with this backup?', (close) => [
    h('p', {}, `In the file: ${describe(summarize(data))}`),
    h('p', {}, `On this device now: ${describe(current)}`),
    h('p', { class: 'note' }, 'Everything on this device is replaced, and your backup file is updated to match.'),
    button('Download what is on this device first', exportJson, { iconName: 'download' }),
    dialogActions(button('Cancel', () => close(false)), button('Replace my data', () => close(true), { kind: 'primary' })),
  ]);
  if (!ok) return;
  await store.importData(data);
  toast('Backup restored');
}

async function useExisting() {
  let found;
  try {
    found = await backupService.pickExisting();
  } catch (error) {
    toast(error.message, { duration: 8000 });
    return;
  }
  if (!found) return;
  const current = summarize(await store.snapshot());
  const winner = await openDialog('Which copy should be kept?', (close) => [
    h('p', {}, `In the file: ${describe(summarize(found.data))}`),
    h('p', {}, `On this device: ${describe(current)}`),
    h('p', { class: 'note' }, 'The copy you do not keep is replaced.'),
    dialogActions(
      button('Cancel', () => close(null)),
      button('Keep this device’s data', () => close('device')),
      button('Restore from the file', () => close('file'), { kind: 'primary' }),
    ),
  ]);
  if (!winner) return;
  // The click that closed the dialog is what lets Chrome ask for write access.
  try {
    await backupService.adopt(found, winner);
    toast(winner === 'file' ? 'Restored. Automatic backup is on.' : 'Automatic backup is on.');
  } catch (error) {
    toast(error.message, { duration: 8000 });
  }
}

function backupPanel() {
  const { backup, supported } = backupService;
  const [label, fallback] = BACKUP_TEXT[backup.status];
  const connected = Boolean(backup.fileName);
  const run = (action) => async () => {
    try {
      await action();
    } catch (error) {
      toast(error.message, { duration: 8000 });
    }
  };
  return h(
    'section',
    { class: 'panel', id: 'backup-panel' },
    h('header', { class: 'panel-head' }, h('h2', {}, 'Automatic backup'), h('span', { class: `status status-${backup.status}` }, label)),
    h('p', {}, backup.message || fallback),
    connected
      ? h('p', { class: 'file-line' }, h('strong', { dir: 'auto' }, backup.fileName), h('span', { class: 'muted' }, ` Last saved: ${timeAgo(backup.savedAt)}`))
      : null,
    supported
      ? h(
          'div',
          { class: 'button-row' },
          backup.status === 'needs-permission' ? button('Allow and resume', run(backupService.reconnect), { kind: 'primary', key: 'reconnect' }) : null,
          connected ? button('Back up now', run(backupService.flush), { key: 'backup-now', iconName: 'refresh-cw' }) : null,
          button(connected ? 'Change to a new file' : 'Create a backup file', run(backupService.createFile), { kind: connected ? 'ghost' : 'primary', key: 'create-backup', iconName: 'hard-drive' }),
          button('Use an existing backup', useExisting, { key: 'use-backup', iconName: 'file-up' }),
          connected ? button('Disconnect', run(backupService.disconnect), { key: 'disconnect' }) : null,
        )
      : null,
    h('p', { class: 'note' }, 'Tip: save the file inside your OneDrive or Google Drive folder to get a cloud copy as well.'),
  );
}

function exportPanel() {
  const input = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true,
    onChange: async (event) => {
      const [file] = event.target.files;
      event.target.value = '';
      if (file) await importFile(file);
    },
  });
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, 'Export and import'),
    h('p', {}, 'A JSON backup holds everything. The CSV is your check history, for a spreadsheet.'),
    h(
      'div',
      { class: 'button-row' },
      button('Export backup (JSON)', exportJson, { iconName: 'download', key: 'export-json' }),
      button('Export history (CSV)', exportCsv, { iconName: 'download', key: 'export-csv' }),
      button('Import a backup', () => input.click(), { iconName: 'upload', key: 'import' }),
      input,
    ),
  );
}

function preferencesPanel() {
  const { settings, today } = store.state;
  const hours = ['Midnight', '1 AM', '2 AM', '3 AM', '4 AM', '5 AM', '6 AM'];
  const dayStart = h(
    'select',
    { dataset: { key: 'day-start' }, onChange: (event) => store.saveSettings({ dayStartHour: Number(event.target.value) }) },
    hours.map((label, hour) => h('option', { value: hour }, label)),
  );
  dayStart.value = String(settings.dayStartHour);

  const percentInput = (key) =>
    h('input', {
      type: 'number', min: 1, max: 100, class: 'short', value: valueOn(settings[key], today), dataset: { key },
      onChange: (event) => {
        const value = Number(event.target.value);
        if (Number.isInteger(value) && value >= 1 && value <= 100) store.setTarget(key, value);
        else {
          event.target.value = valueOn(settings[key], today);
          toast('Enter a whole number from 1 to 100.');
        }
      },
    });

  const skip = h('input', {
    type: 'checkbox', checked: settings.showSkip, dataset: { key: 'show-skip' },
    onChange: (event) => store.saveSettings({ showSkip: event.target.checked }),
  });

  const row = (label, hint, control) =>
    h('label', { class: 'setting' }, h('span', {}, h('strong', {}, label), h('small', {}, hint)), control);

  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, 'Preferences'),
    row('A day ends at', 'Checks made before this hour count for the previous day.', dayStart),
    row('Success target (%)', 'Default for each habit. A change applies from today.', percentInput('successPct')),
    row('Monthly goal (%)', 'The month turns green when you reach it.', percentInput('monthlyGoal')),
    row('Skip and Day off buttons', 'Rest days that do not break a streak.', skip),
  );
}

function devicePanel(app) {
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, 'This device'),
    h(
      'div',
      { class: 'setting' },
      h('span', {}, h('strong', {}, 'Storage protection'), h('small', {}, app.persisted
        ? 'Chrome will not clear your data on its own to free up space.'
        : 'Chrome has not promised to keep the data yet. Installing the app usually fixes this.')),
      app.persisted ? h('span', { class: 'status status-saved' }, 'Protected') : button('Ask Chrome', app.requestPersist, { key: 'persist' }),
    ),
    h(
      'div',
      { class: 'setting' },
      h('span', {}, h('strong', {}, 'Installed app'), h('small', {}, app.installed
        ? 'You are using the installed app.'
        : 'Install it to open Cadence from its own icon and window. In Chrome: the install icon in the address bar, or menu, then Cast, save, and share, then Install page as app.')),
      app.installed ? h('span', { class: 'status status-saved' }, 'Installed') : app.canInstall ? button('Install Cadence', app.install, { kind: 'primary', iconName: 'monitor-down', key: 'install' }) : null,
    ),
    h(
      'div',
      { class: 'setting' },
      h('span', {}, h('strong', {}, `Version ${globalThis.APP_VERSION}`), h('small', {}, 'Works offline after the first visit.')),
      button('Check for updates', app.checkForUpdate, { key: 'update-check' }),
    ),
  );
}

function dangerPanel() {
  const erase = async () => {
    const choice = await openDialog('Erase everything on this device?', (close) => {
      const withStarters = button('Erase and add starter habits', () => close({ withStarters: true }), { kind: 'danger', disabled: true });
      const empty = button('Erase and start empty', () => close({ withStarters: false }), { kind: 'danger', disabled: true });
      const confirm = h('input', {
        type: 'text', autocomplete: 'off', placeholder: 'ERASE',
        onInput: (event) => (withStarters.disabled = empty.disabled = event.target.value.trim().toUpperCase() !== 'ERASE'),
      });
      return [
        h('p', {}, 'All habits and history on this device are removed. Your backup file is left as it is and gets disconnected.'),
        h('label', { class: 'field' }, h('span', {}, 'Type ERASE to confirm'), confirm),
        dialogActions(button('Cancel', () => close(null)), withStarters, empty),
      ];
    });
    if (!choice) return;
    await backupService.disconnect();
    await store.eraseAll(choice);
    toast('Erased');
  };
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, 'Start over'),
    h('p', {}, 'Useful for clearing test data before you begin for real.'),
    button('Erase everything', erase, { kind: 'danger', iconName: 'trash-2', key: 'erase' }),
  );
}

export function settingsView(app) {
  return [
    h('header', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Backup & settings'), h('p', {}, 'Your data stays on this laptop and in the file you choose.'))),
    h('div', { class: 'settings-grid' }, backupPanel(), exportPanel(), preferencesPanel(), devicePanel(app), dangerPanel()),
  ];
}
