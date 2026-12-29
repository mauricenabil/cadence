// Entry point: the shell, navigation, keyboard, offline support and installation.
import * as backupService from './backup.js';
import { addDays } from './domain/dates.js';
import * as store from './store.js';
import { habitDialog } from './ui/dialogs.js';
import { button, h, icon, iconButton, toast } from './ui/dom.js';
import { habitsView } from './ui/habits.js';
import { BACKUP_TEXT, settingsView } from './ui/settings.js';
import { todayView } from './ui/today.js';

const ROUTES = [
  { id: 'today', label: 'Today', icon: 'calendar-check' },
  { id: 'habits', label: 'Habits', icon: 'list-checks' },
  { id: 'settings', label: 'Backup & settings', icon: 'settings' },
];

const nav = document.getElementById('nav');
const main = document.getElementById('main');
let selected = '';
let installPrompt = null;
let waitingWorker = null;
let updating = false;
let starterNoteDismissed = false;

const app = {
  persisted: false,
  get installed() {
    return matchMedia('(display-mode: standalone)').matches;
  },
  get canInstall() {
    return installPrompt !== null;
  },
  async install() {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    await requestPersist();
    render();
  },
  async requestPersist() {
    await requestPersist();
    if (!app.persisted) toast('Chrome said not yet. Install the app, then try again.', { duration: 7000 });
    render();
  },
  async checkForUpdate() {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (!registration) return toast('Updates work once the app is online.');
    try {
      await registration.update();
      if (!registration.installing && !registration.waiting) toast('You have the latest version.');
    } catch {
      toast('Could not check. Are you offline?');
    }
  },
};

async function requestPersist() {
  if (!navigator.storage?.persist) return;
  app.persisted = (await navigator.storage.persisted()) || (await navigator.storage.persist());
}

const route = () => {
  const id = location.hash.replace('#', '');
  return ROUTES.some((r) => r.id === id) ? id : 'today';
};

const ui = {
  get selected() {
    return selected;
  },
  select(date) {
    selected = date > store.state.today ? store.state.today : date;
    render();
  },
  async addHabit() {
    await habitDialog(null);
  },
};

function renderNav() {
  const { backup } = backupService;
  const [label] = BACKUP_TEXT[backup.status];
  const current = route();
  nav.replaceChildren(
    h('div', { class: 'brand' }, h('img', { src: 'icons/icon.svg', alt: '', width: 32, height: 32 }), h('span', {}, 'Cadence')),
    h(
      'ul',
      {},
      ROUTES.map((r) =>
        h('li', {}, h('a', { href: `#${r.id}`, 'aria-current': r.id === current ? 'page' : undefined, dataset: { key: `nav-${r.id}` } }, icon(r.icon), h('span', {}, r.label))),
      ),
    ),
    h(
      'a',
      { href: '#settings', class: `backup-chip status-${backup.status}`, dataset: { key: 'backup-chip' } },
      icon(backup.status === 'saved' || backup.status === 'saving' ? 'shield-check' : 'triangle-alert', 16),
      h('span', {}, `Backup: ${label.toLowerCase()}`),
    ),
  );
}

function banners() {
  const list = [];
  const { backup } = backupService;
  if (waitingWorker) {
    list.push(
      h('div', { class: 'banner' }, h('span', {}, 'A new version is ready.'), button('Update now', () => {
        updating = true;
        waitingWorker.postMessage('skipWaiting');
      }, { kind: 'primary', key: 'apply-update' })),
    );
  }
  if (backup.status === 'needs-permission') {
    list.push(
      h('div', { class: 'banner is-warning' }, h('span', {}, `Backup is paused. Chrome needs permission to write ${backup.fileName}.`), button('Allow and resume', () => backupService.reconnect(), { kind: 'primary', key: 'banner-reconnect' })),
    );
  }
  if (backup.status === 'blocked' || backup.status === 'error') {
    list.push(h('div', { class: 'banner is-warning' }, h('span', {}, backup.message), h('a', { href: '#settings', class: 'btn btn-ghost' }, 'Open backup settings')));
  }
  if (store.state.firstRun && !starterNoteDismissed && route() === 'today') {
    list.push(
      h(
        'div',
        { class: 'banner' },
        h('span', {}, 'These are starter habits. Change or delete any of them in Habits, then set up a backup file.'),
        h('a', { href: '#habits', class: 'btn btn-ghost' }, 'Edit habits'),
        iconButton('x', 'Dismiss', () => {
          starterNoteDismissed = true;
          render();
        }),
      ),
    );
  }
  return list;
}

function render() {
  const focusKey = document.activeElement?.dataset?.key;
  const current = route();
  renderNav();
  const view = current === 'habits' ? habitsView() : current === 'settings' ? settingsView(app) : todayView(ui);
  main.replaceChildren(...[...banners(), ...view].filter(Boolean));
  document.title = current === 'today' ? 'Cadence' : `${ROUTES.find((r) => r.id === current).label} · Cadence`;
  if (focusKey) document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
}

function onKey(event) {
  if (route() !== 'today' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (document.querySelector('dialog[open]') || event.target.matches('input:not([type=checkbox]), select, textarea')) return;
  if (event.key === 'ArrowLeft') ui.select(addDays(selected, -1));
  else if (event.key === 'ArrowRight') ui.select(addDays(selected, 1));
  else if (event.key.toLowerCase() === 't') ui.select(store.state.today);
  else return;
  event.preventDefault();
}

function checkDay() {
  const previous = store.refreshToday();
  if (previous && selected === previous) ui.select(store.state.today);
}

async function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    const offer = (worker) => {
      if (!navigator.serviceWorker.controller) return; // first install, nothing to replace
      waitingWorker = worker;
      render();
    };
    if (registration.waiting) offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed') offer(worker);
      });
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (updating) location.reload();
    });
  } catch (error) {
    console.warn('Offline support is unavailable:', error);
  }
}

async function start() {
  await store.init();
  selected = store.state.today;
  store.subscribe(() => {
    if (selected > store.state.today) selected = store.state.today;
    render();
  });
  backupService.onBackupChange(render);
  addEventListener('hashchange', () => {
    render();
    scrollTo(0, 0);
  });
  addEventListener('keydown', onKey);
  addEventListener('focus', checkDay);
  setInterval(checkDay, 60_000);
  addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    render();
  });
  addEventListener('appinstalled', () => {
    installPrompt = null;
    requestPersist().then(render);
  });
  render();
  await backupService.init();
  await requestPersist();
  render();
  await registerWorker();
}

start().catch((error) => {
  console.error(error);
  main.replaceChildren(
    h('section', { class: 'panel empty' },
      h('h1', {}, 'Cadence could not open its database'),
      h('p', {}, 'Close other Cadence windows and reload. Your backup file is not affected.'),
      h('p', { class: 'muted' }, String(error?.message ?? error)),
      button('Reload', () => location.reload(), { kind: 'primary' })),
  );
});
