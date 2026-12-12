import type { Frame } from './types';

// This database belongs exclusively to the Guild. A previous version of the
// site may still have independent farm save slots under the same origin.
const databaseName = 'geb-guild-v1';
let database: Promise<IDBDatabase> | undefined;

export interface BrowserSession {
  id: string;
  token: string;
  started: number;
  elapsed_ms: number;
  original_actor: string;
  // The Rust core owns the complete serialized game, including its rules.
  game: {
    seq: number;
    status: string;
    config: { actor: string; mode: string; max_seconds: number };
  };
}

interface StoredFrame extends Frame {
  run_id: string;
  request_key?: string;
  fingerprint?: string;
}

export function openBrowserStore(): Promise<IDBDatabase> {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('sessions', {keyPath: 'id'});
      const frames = db.createObjectStore('frames', {keyPath: ['run_id', 'seq']});
      frames.createIndex('run_id', 'run_id');
      // Only human actions have a key. Retries can reuse the original frame
      // without duplicating the entire replay in each session checkpoint.
      frames.createIndex('request', ['run_id', 'request_key'], {unique: true});
    };
    request.onerror = () => reject(new Error('无法打开浏览器存档。请允许此网站使用本地存储。'));
    request.onblocked = () => reject(new Error('请关闭此游戏的其他标签页，再打开存档。'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      resolve(db);
    };
  }).catch(error => { database = undefined; throw error; });
}

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getSession(id: string): Promise<BrowserSession | undefined> {
  const db = await openBrowserStore();
  return read(db.transaction('sessions').objectStore('sessions').get(id));
}

export async function listSessions(): Promise<BrowserSession[]> {
  const db = await openBrowserStore();
  return read(db.transaction('sessions').objectStore('sessions').getAll());
}

export async function readFrames(id: string): Promise<Frame[]> {
  const db = await openBrowserStore();
  const frames: StoredFrame[] = await read(db.transaction('frames').objectStore('frames').index('run_id').getAll(id));
  return frames.map(({seq, timestamp_ms, action, events, observation}) => ({seq, timestamp_ms, action, events, observation}));
}

export async function findRequest(id: string, key: string): Promise<StoredFrame | undefined> {
  const db = await openBrowserStore();
  return read(db.transaction('frames').objectStore('frames').index('request').get([id, key]));
}

// Compare and commit the session and its frame together, including across tabs.
// The monotonic sequence is the revision; creation requires an absent record.
export async function writeStep(session: BrowserSession, frame: StoredFrame, previousSeq?: number): Promise<void> {
  const db = await openBrowserStore();
  const tx = db.transaction(['sessions', 'frames'], 'readwrite');
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? Object.assign(new Error('存档已在另一标签页更新，请刷新当前进度后再试。'), {status: 409}));
    const sessions = tx.objectStore('sessions');
    const lookup = sessions.get(session.id);
    lookup.onsuccess = () => {
      if (lookup.result?.game.seq !== previousSeq) { tx.abort(); return; }
      sessions.put(session);
      tx.objectStore('frames').add(frame);
    };
  });
}
