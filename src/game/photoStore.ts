/**
 * Full-size copies of photos (for postcards), kept in IndexedDB because they're far too big for the
 * localStorage save. Keyed by photo id. Everything here is best-effort: if storage fails, postcards
 * fall back to the small thumbnail.
 */
const DB = 'expedition-photos';
const STORE = 'photos';
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r ? r.result : undefined);
    t.onerror = () => reject(t.error);
  });
}

export async function putPhoto(id: number, blob: Blob) {
  try { await tx('readwrite', (s) => { s.put(blob, id); }); } catch { /* ignore */ }
}

export async function getPhoto(id: number): Promise<Blob | null> {
  try { return ((await tx<Blob>('readonly', (s) => s.get(id))) as Blob | undefined) ?? null; } catch { return null; }
}

/** Storage can hang as well as fail (say, blocked by another tab), and nothing that waits on it should hang too. */
const inTime = <T>(work: Promise<T>) => Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Storage timed out')), 8000))]);

/** Other things too big for the localStorage save, under text keys beside the photos. False if it couldn't be stored. */
export async function putValue(key: string, value: unknown): Promise<boolean> {
  try { await inTime(tx('readwrite', (s) => { s.put(value, key); })); return true; } catch { return false; }
}

/** Undefined if there's nothing under that key. Rejects if the storage can't be read, which isn't the same thing. */
export function getValue<T>(key: string): Promise<T | undefined> {
  return inTime(tx<T>('readonly', (s) => s.get(key) as IDBRequest<T>));
}

export async function deletePhotos(ids: number[]) {
  if (!ids.length) return;
  try { await tx('readwrite', (s) => { for (const id of ids) s.delete(id); }); } catch { /* ignore */ }
}

export async function clearPhotos() {
  try { await tx('readwrite', (s) => { s.clear(); }); } catch { /* ignore */ }
}
