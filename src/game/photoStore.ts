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

export async function deletePhotos(ids: number[]) {
  if (!ids.length) return;
  try { await tx('readwrite', (s) => { for (const id of ids) s.delete(id); }); } catch { /* ignore */ }
}

export async function clearPhotos() {
  try { await tx('readwrite', (s) => { s.clear(); }); } catch { /* ignore */ }
}
