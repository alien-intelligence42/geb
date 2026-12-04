import type { Frame } from './types';
import { browserDatabaseName, currentSaveId } from './browser-save-slots';

export interface BrowserSession {
 id: string;
 token: string;
 game: any;
 started: number;
 updated: number;
 ended: number | null;
 elapsed_ms: number;
 original_actor: string;
 revision: string;
 idempotency: Record<string, { fingerprint: string; result: any }>;
}
export interface StoredFrame extends Frame { run_id: string }
export interface StoreSnapshot { sessions: BrowserSession[]; frames: StoredFrame[] }

let database: Promise<IDBDatabase> | undefined;
let fallbackQueue: Promise<unknown> = Promise.resolve();

function openSaveDatabase(name: string): Promise<IDBDatabase> {
 return new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open(name, 1);
  request.onupgradeneeded = () => {
   const db = request.result;
   db.createObjectStore('sessions', { keyPath: 'id' });
   const frames = db.createObjectStore('frames', { keyPath: ['run_id', 'seq'] });
   frames.createIndex('run_id', 'run_id');
   db.createObjectStore('meta', { keyPath: 'key' });
  };
  request.onerror = () => reject(new Error('无法打开浏览器存档。请允许此网站使用本地存储。'));
  request.onblocked = () => reject(new Error('请关闭此游戏的其他标签页，再打开存档。'));
  request.onsuccess = () => {
   request.result.onversionchange = () => request.result.close();
   resolve(request.result);
  };
 });
}
export function openBrowserStore(): Promise<IDBDatabase> {
 return database ??= openSaveDatabase(browserDatabaseName()).then(db => {
  db.onversionchange = () => { db.close(); database = undefined; };
  return db;
 }).catch(error => { database = undefined; throw error; });
}
export async function probeBrowserSaveStore(id: string): Promise<void> {
 const db = await openSaveDatabase(browserDatabaseName(id));
 db.close();
}

/** Web Locks coordinate tabs; the transaction revision check also protects browsers without them. */
export async function withBrowserWriteLock<T>(operation: () => Promise<T>): Promise<T> {
 if (globalThis.navigator?.locks) return navigator.locks.request(currentSaveId === 'default' ? 'geb.browser.write' : `geb.browser.write.${currentSaveId}`, operation);
 const pending = fallbackQueue.then(operation, operation);
 fallbackQueue = pending.catch(() => undefined);
 return pending;
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
 return new Promise((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onabort = () => reject(transaction.error ?? new Error('存档写入失败，原有进度未改变。'));
  transaction.onerror = () => { /* onabort carries the final failure. */ };
 });
}
function readRequest<T>(request: IDBRequest<T>): Promise<T> {
 return new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
 });
}

export async function readBrowserSession(id: string): Promise<BrowserSession | undefined> {
 const db = await openBrowserStore();
 return readRequest(db.transaction('sessions').objectStore('sessions').get(id));
}
export async function listBrowserSessions(): Promise<BrowserSession[]> {
 const db = await openBrowserStore();
 return readRequest(db.transaction('sessions').objectStore('sessions').getAll());
}
export async function readBrowserFrames(id: string): Promise<StoredFrame[]> {
 const db = await openBrowserStore();
 return readRequest(db.transaction('frames').objectStore('frames').index('run_id').getAll(id));
}

export async function writeBrowserStep(session: BrowserSession, frame: StoredFrame, previousRevision: string | null): Promise<void> {
 const db = await openBrowserStore();
 const transaction = db.transaction(['sessions', 'frames'], 'readwrite');
 const completion = transactionComplete(transaction);
 const sessions = transaction.objectStore('sessions');
 let conflict = false;
 const lookup = sessions.get(session.id);
 lookup.onsuccess = () => {
  const previous = lookup.result as BrowserSession | undefined;
  if ((previous?.revision ?? null) !== previousRevision) { conflict = true; transaction.abort(); return; }
  sessions.put(session);
  transaction.objectStore('frames').add(frame);
 };
 try { await completion; }
 catch (error) {
  if (conflict) throw Object.assign(new Error('存档已在另一标签页更新，请刷新当前进度后再试。'), { status: 409 });
  throw error;
 }
}

export async function readBrowserSnapshot(): Promise<StoreSnapshot> {
 const db = await openBrowserStore();
 const transaction = db.transaction(['sessions', 'frames']);
 const sessions = readRequest<BrowserSession[]>(transaction.objectStore('sessions').getAll());
 const frames = readRequest<StoredFrame[]>(transaction.objectStore('frames').getAll());
 return { sessions: await sessions, frames: await frames };
}

/** Imported records and their UI snapshot share one atomic IndexedDB commit. */
export async function replaceBrowserSnapshot(snapshot: StoreSnapshot, ui: Record<string, string>): Promise<void> {
 const db = await openBrowserStore();
 const transaction = db.transaction(['sessions', 'frames', 'meta'], 'readwrite');
 const completion = transactionComplete(transaction);
 const sessions = transaction.objectStore('sessions'), frames = transaction.objectStore('frames');
 sessions.clear(); frames.clear();
 for (const session of snapshot.sessions) sessions.put(session);
 for (const frame of snapshot.frames) frames.put(frame);
 transaction.objectStore('meta').put({ key: 'import-ui', value: ui });
 await completion;
}

export async function takeImportedUI(): Promise<Record<string, string> | undefined> {
 const db = await openBrowserStore();
 const record = await readRequest<{ key: string; value: Record<string, string> } | undefined>(db.transaction('meta').objectStore('meta').get('import-ui'));
 return record?.value;
}
export async function clearImportedUI(): Promise<void> {
 const db = await openBrowserStore(), transaction = db.transaction('meta', 'readwrite');
 const completion = transactionComplete(transaction);
 transaction.objectStore('meta').delete('import-ui');
 await completion;
}
