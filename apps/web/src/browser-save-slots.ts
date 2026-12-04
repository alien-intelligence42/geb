export interface SaveSlot {
 id: string;
 name: string;
 number: number;
 createdAt: number;
}
interface SaveManifest { version: 1; active: string; slots: SaveSlot[] }

const MANIFEST_KEY = 'geb.save-slots.v1';
const DEFAULT_ID = 'default';
const BROWSER = typeof __GEB_BROWSER__ !== 'undefined' && __GEB_BROWSER__;
const validId = (id: unknown): id is string => typeof id === 'string' && (id === DEFAULT_ID || /^save_[a-f0-9]{32}$/.test(id));
const initialManifest = (): SaveManifest => ({ version: 1, active: DEFAULT_ID, slots: [{ id: DEFAULT_ID, name: '', number: 1, createdAt: 0 }] });
const damagedManifest = () => new Error('存档列表无法读取，现有存档未被修改。');

function readManifest(): SaveManifest {
 let raw: string | null;
 try { raw = localStorage.getItem(MANIFEST_KEY); }
 catch { throw new Error('无法读取本机存档，请允许此网站使用本地存储。'); }
 if (raw === null) return initialManifest();
 let value: any;
 try { value = JSON.parse(raw); } catch { throw damagedManifest(); }
 if (!value || value.version !== 1 || !validId(value.active) || !Array.isArray(value.slots) || !value.slots.length) throw damagedManifest();
 const ids = new Set<string>(), numbers = new Set<number>();
 for (const slot of value.slots) {
  if (!slot || !validId(slot.id) || ids.has(slot.id) || typeof slot.name !== 'string' || slot.name.length > 80
   || !Number.isSafeInteger(slot.number) || slot.number < 1 || numbers.has(slot.number)
   || !Number.isSafeInteger(slot.createdAt) || slot.createdAt < 0
   || (slot.id === DEFAULT_ID && (slot.number !== 1 || slot.createdAt !== 0))) throw damagedManifest();
  ids.add(slot.id); numbers.add(slot.number);
 }
 if (!ids.has(DEFAULT_ID) || !ids.has(value.active)) throw damagedManifest();
 return { version: 1, active: value.active, slots: value.slots.map((slot: SaveSlot) => ({ id: slot.id, name: slot.name, number: slot.number, createdAt: slot.createdAt })) };
}

let startupError: Error | undefined;
const startupManifest = (() => {
 if (!BROWSER) return initialManifest();
 try { return readManifest(); }
 catch (error) { startupError = error as Error; return initialManifest(); }
})();
/** Fixed for this page: an older tab must never write into a newly selected save. */
export const currentSaveId = startupManifest.active;

export function assertSaveSlotReady(): void {
 if (startupError) throw startupError;
}
export function browserDatabaseName(id = currentSaveId): string {
 assertSaveSlotReady();
 if (!validId(id)) throw new Error('找不到这份存档。');
 return id === DEFAULT_ID ? 'geb.browser.v1' : `geb.browser.v1.${id}`;
}
export function gameStorageKey(key: string): string {
 return !BROWSER || currentSaveId === DEFAULT_ID ? key : `geb.save.${currentSaveId}.${key}`;
}
/** Only gameplay state uses this adapter; language and audio remain device preferences. */
export const gameStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
 getItem(key) {
  // Let the interface render its storage error without falling back to another save.
  if (startupError) return null;
  return localStorage.getItem(gameStorageKey(key));
 },
 setItem(key, value) { assertSaveSlotReady(); localStorage.setItem(gameStorageKey(key), value); },
 removeItem(key) { assertSaveSlotReady(); localStorage.removeItem(gameStorageKey(key)); },
};

let registryDatabase: Promise<IDBDatabase> | undefined;
function openRegistryLock(): Promise<IDBDatabase> {
 return registryDatabase ??= new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('geb.save-slots.lock.v1', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('lock');
  request.onerror = () => reject(request.error);
  request.onblocked = () => reject(new Error('请关闭此游戏的其他标签页，再打开存档。'));
  request.onsuccess = () => {
   const db = request.result;
   db.onversionchange = () => { db.close(); registryDatabase = undefined; };
   resolve(db);
  };
 }).catch(error => { registryDatabase = undefined; throw error; });
}
/** The fallback transaction serializes manifest writes across tabs without Web Locks. */
async function withManifestLock<T>(operation: () => T): Promise<T> {
 if (globalThis.navigator?.locks) return navigator.locks.request('geb.save-slots.registry', operation);
 const db = await openRegistryLock();
 return new Promise<T>((resolve, reject) => {
  const transaction = db.transaction('lock', 'readwrite');
  let result: T, error: unknown;
  transaction.oncomplete = () => resolve(result);
  transaction.onabort = () => reject(error ?? transaction.error ?? new Error('无法更新存档列表，现有存档未被修改。'));
  transaction.onerror = () => { /* onabort provides the final failure. */ };
  transaction.objectStore('lock').get('manifest').onsuccess = () => {
   try { result = operation(); }
   catch (failure) { error = failure; transaction.abort(); }
  };
 });
}
function currentManifest(): SaveManifest {
 assertSaveSlotReady();
 const manifest = readManifest();
 if (!manifest.slots.some(slot => slot.id === currentSaveId)) throw damagedManifest();
 return manifest;
}
function saveManifest(manifest: SaveManifest): void {
 // A single atomic storage write changes the list and selection together.
 localStorage.setItem(MANIFEST_KEY, JSON.stringify(manifest));
}
export async function listSaveSlots(): Promise<SaveSlot[]> {
 return currentManifest().slots;
}
export async function createSaveSlot(name = ''): Promise<SaveSlot> {
 assertSaveSlotReady();
 if (!BROWSER) throw new Error('新建存档仅适用于浏览器版游戏。');
 if (typeof name !== 'string' || name.trim().length > 80) throw new Error('存档名称最多为 80 个字符。');
 currentManifest();
 const id = `save_${crypto.randomUUID().replaceAll('-', '')}`;
 // Probe the durable store before selecting it. A failed registry write leaves
 // only an unused empty database; the old save and its selection stay intact.
 await (await import('./browser-store')).probeBrowserSaveStore(id);
 return withManifestLock(() => {
  const manifest = currentManifest();
  const slot: SaveSlot = { id, name: name.trim(), number: Math.max(...manifest.slots.map(slot => slot.number)) + 1, createdAt: Date.now() };
  saveManifest({ version: 1, active: id, slots: [...manifest.slots, slot] });
  return slot;
 });
}
export async function selectSaveSlot(id: string): Promise<void> {
 assertSaveSlotReady();
 if (!BROWSER || !currentManifest().slots.some(slot => slot.id === id)) throw new Error('找不到这份存档。');
 await (await import('./browser-store')).probeBrowserSaveStore(id);
 await withManifestLock(() => {
  const manifest = currentManifest();
  if (!manifest.slots.some(slot => slot.id === id)) throw new Error('找不到这份存档。');
  if (manifest.active !== id) saveManifest({ ...manifest, active: id });
 });
}
