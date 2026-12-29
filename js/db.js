// Thin promise wrapper over IndexedDB. All stores for later phases already exist,
// so adding screens does not require changing the database.
import { DATA_STORES } from './domain/transfer.js';

const DB_NAME = 'cadence';
const DB_VERSION = 1;

const KEY_PATHS = {
  habits: 'id',
  categories: 'id',
  logs: ['date', 'habitId'],
  days: 'date',
  drinks: 'id',
  intake: 'id',
  reviews: ['period', 'periodStart'],
  rewards: 'id',
};

let dbPromise;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of DATA_STORES) db.createObjectStore(store, { keyPath: KEY_PATHS[store] });
      db.createObjectStore('kv'); // settings, backup file handle
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

/** Runs `work(transaction)` and resolves once the transaction has committed. */
export async function transaction(stores, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    tx.oncomplete = () => resolve(result?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('The change was not saved.'));
    result = work(tx);
  });
}

export const get = (store, key) => transaction([store], 'readonly', (tx) => tx.objectStore(store).get(key));
export const getAll = (store) => transaction([store], 'readonly', (tx) => tx.objectStore(store).getAll());
export const put = (store, value, key) =>
  transaction([store], 'readwrite', (tx) => tx.objectStore(store).put(value, key));
export const remove = (store, key) => transaction([store], 'readwrite', (tx) => tx.objectStore(store).delete(key));

/** Reading years of history takes a moment, so a change that leaves it alone can skip it. */
export async function readAll({ withLogs = true } = {}) {
  const data = {};
  for (const store of DATA_STORES) {
    if (withLogs || store !== 'logs') data[store] = await getAll(store);
  }
  data.settings = (await get('kv', 'settings')) ?? null;
  return data;
}

/** Replaces every record in one transaction: either all of it lands or none of it. */
export function replaceAll(data) {
  return transaction([...DATA_STORES, 'kv'], 'readwrite', (tx) => {
    for (const store of DATA_STORES) {
      const objectStore = tx.objectStore(store);
      objectStore.clear();
      for (const row of data[store]) objectStore.put(row);
    }
    tx.objectStore('kv').put(data.settings, 'settings');
  });
}
