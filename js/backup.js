// Automatic backup to a file the user chooses (File System Access API, Chrome and Edge).
// Two safety rules:
//   1. A file holding history is never overwritten by different or empty data unless
//      the user picks "keep this device's data".
//   2. A file that is not a Cadence backup is never overwritten.
import * as db from './db.js';
import { logicalToday } from './domain/dates.js';
import { buildBackup, parseBackup } from './domain/transfer.js';
import * as store from './store.js';

export const supported = 'showSaveFilePicker' in globalThis && 'showOpenFilePicker' in globalThis;

export const backup = {
  status: supported ? 'off' : 'unsupported', // off | saving | saved | needs-permission | blocked | error | unsupported
  fileName: '',
  savedAt: null,
  message: '',
};

const WRITE_DELAY = 1200;
const FILE_TYPES = [{ description: 'Cadence backup', accept: { 'application/json': ['.json'] } }];

let handle = null;
let trusted = false; // the file on disk has been checked in this session
let timer = null;
let queue = Promise.resolve();
const listeners = new Set();

export const onBackupChange = (fn) => listeners.add(fn);

function update(patch) {
  Object.assign(backup, patch);
  listeners.forEach((fn) => fn());
}

export async function init() {
  if (!supported) return;
  store.onLocalChange(schedule);
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer) flush();
  });
  const saved = await db.get('kv', 'backup');
  if (!saved) return;
  handle = saved.handle;
  update({ fileName: handle.name, savedAt: saved.savedAt ?? null });
  await flush();
}

export function schedule() {
  if (!handle) return;
  clearTimeout(timer);
  timer = setTimeout(flush, WRITE_DELAY);
}

/** Writes now. Calls are queued so two writes never overlap. */
export function flush() {
  clearTimeout(timer);
  timer = null;
  queue = queue.then(write);
  return queue;
}

async function write() {
  if (!handle) return;
  try {
    if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
      update({ status: 'needs-permission', message: '' });
      return;
    }
    const data = await store.snapshot();
    if (!trusted && !(await safeToOverwrite(data))) return;
    update({ status: 'saving' });
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify(buildBackup(data)));
    await writable.close();
    trusted = true;
    const savedAt = new Date().toISOString();
    await db.put('kv', { handle, savedAt }, 'backup');
    update({ status: 'saved', savedAt, message: '' });
  } catch (error) {
    const message =
      error.name === 'NotFoundError'
        ? 'The backup file was moved or deleted. Choose it again.'
        : `Could not write the backup file (${error.message || error.name}).`;
    update({ status: error.name === 'NotAllowedError' ? 'needs-permission' : 'error', message });
  }
}

async function safeToOverwrite(data) {
  const text = await (await handle.getFile()).text();
  if (!text.trim()) return true;
  let existing;
  try {
    existing = parseBackup(text);
  } catch {
    update({ status: 'blocked', message: 'This file holds something else, so Cadence has not touched it.' });
    return false;
  }
  const otherData = existing.settings.datasetId !== data.settings.datasetId;
  if (existing.logs.length > 0 && (data.logs.length === 0 || otherData)) {
    update({
      status: 'blocked',
      message: 'This file has history that is not on this device, so it was not overwritten. Use “Use an existing backup” to restore it.',
    });
    return false;
  }
  return true;
}

/** Call from a click. Asks Chrome to let us write the remembered file again. */
export async function reconnect() {
  if (!handle) return;
  if ((await handle.requestPermission({ mode: 'readwrite' })) === 'granted') await flush();
}

async function remember(newHandle) {
  handle = newHandle;
  trusted = false;
  await db.put('kv', { handle, savedAt: null }, 'backup');
  update({ fileName: handle.name, savedAt: null, status: 'saving', message: '' });
}

const cancelled = (error) => error.name === 'AbortError';

/** New file. A dated name keeps it from landing on top of an older backup. */
export async function createFile() {
  let picked;
  try {
    const today = logicalToday(new Date(), store.state.settings.dayStartHour);
    picked = await showSaveFilePicker({ id: 'cadence-backup', suggestedName: `cadence-backup-${today}.json`, types: FILE_TYPES });
  } catch (error) {
    if (cancelled(error)) return false;
    throw error;
  }
  await remember(picked);
  await flush();
  return true;
}

/** Opens a file without changing it, so the user can decide which copy wins. */
export async function pickExisting() {
  let picked;
  try {
    [picked] = await showOpenFilePicker({ id: 'cadence-backup', types: FILE_TYPES });
  } catch (error) {
    if (cancelled(error)) return null;
    throw error;
  }
  const data = parseBackup(await (await picked.getFile()).text());
  return { handle: picked, data };
}

/** Call from a click. winner: 'file' restores it here; 'device' overwrites it. */
export async function adopt({ handle: picked, data }, winner) {
  if ((await picked.requestPermission({ mode: 'readwrite' })) !== 'granted') {
    throw new Error('Chrome did not allow writing to that file.');
  }
  if (winner === 'file') await store.importData(data);
  await remember(picked);
  trusted = true; // the user has just chosen which copy to keep
  await flush();
}

export async function disconnect() {
  clearTimeout(timer);
  handle = null;
  trusted = false;
  await db.remove('kv', 'backup');
  update({ status: 'off', fileName: '', savedAt: null, message: '' });
}
