import type { Mode } from '@/types/workbench';

export const FILE_LIMIT = 10 * 1024 * 1024;
export const PROJECT_FILE_LIMIT = 50 * 1024 * 1024;
export interface FileScope { userId: string; mode: Mode; projectId: string; }
export interface ProjectFile { id: string; scope: string; name: string; type: string; size: number; addedAt: string; }
interface StoredFile extends ProjectFile { blob: Blob; }
export const fileScopeKey = (scope: FileScope) => JSON.stringify([scope.userId, scope.mode, scope.projectId]);
const DB = 'stark-workbench-files-v1';
const TABLE = 'files';
const listeners = new Map<string, Set<() => void>>();
export function subscribeProjectFiles(scope: FileScope, listener: () => void) {
  const key = fileScopeKey(scope); const group = listeners.get(key) ?? new Set();
  group.add(listener); listeners.set(key, group);
  return () => { group.delete(listener); if (!group.size) listeners.delete(key); };
}
function notifyFiles(scope: FileScope) {
  for (const listener of listeners.get(fileScopeKey(scope)) ?? []) listener();
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      const files = request.result.createObjectStore(TABLE, { keyPath: ['scope', 'id'] });
      files.createIndex('scope', 'scope');
    };
    request.onblocked = () => { blocked = true; reject(new Error('File storage is blocked by another tab. Close that tab and retry.')); };
    request.onerror = () => reject(new Error('Local file storage could not be opened. Check browser permissions and retry.'));
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return; }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, result: (value: T) => void, fail: (message: string) => void) => void): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    let result: T; let reason = 'Local file storage failed. Nothing was confirmed saved or removed. Check available device space and retry.';
    let tx: IDBTransaction;
    try { tx = db.transaction(TABLE, mode); } catch { db.close(); reject(new Error(reason)); return; }
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onabort = () => {
      if (tx.error?.name === 'QuotaExceededError') reason = 'Device storage quota exceeded. Free space and retry; no files were added.';
      db.close(); reject(new Error(reason));
    };
    tx.onerror = () => { if (tx.error?.name === 'QuotaExceededError') reason = 'Device storage quota exceeded. Free space and retry; no files were added.'; };
    try { run(tx.objectStore(TABLE), value => { result = value; }, message => { reason = message; tx.abort(); }); }
    catch { tx.abort(); }
  });
}
const metadata = ({ blob: _blob, ...record }: StoredFile): ProjectFile => record;
export async function listProjectFiles(scope: FileScope): Promise<ProjectFile[]> {
  return transaction('readonly', (store, done) => {
    const request = store.index('scope').getAll(fileScopeKey(scope));
    request.onsuccess = () => done((request.result as StoredFile[]).map(metadata));
  });
}
export async function addProjectFiles(scope: FileScope, files: File[]): Promise<void> {
  if (!files.length) return;
  if (files.some(file => file.size > FILE_LIMIT)) throw new Error('Each file must be 10 MiB or smaller. No files were added.');
  const scopeKey = fileScopeKey(scope);
  // Read current usage and write the entire selection in the same transaction.
  // IndexedDB serializes competing writers, including writers in another tab.
  await transaction<void>('readwrite', (store, done, fail) => {
    const request = store.index('scope').getAll(scopeKey);
    request.onsuccess = () => {
      const used = (request.result as StoredFile[]).reduce((sum, file) => sum + file.size, 0);
      if (used + files.reduce((sum, file) => sum + file.size, 0) > PROJECT_FILE_LIMIT) { fail('This selection exceeds the 50 MiB project limit. No files were added.'); return; }
      try {
        for (const file of files) store.add({ id: crypto.randomUUID(), scope: scopeKey, name: file.name, type: file.type || 'application/octet-stream', size: file.size, addedAt: new Date().toISOString(), blob: file } satisfies StoredFile);
        done(undefined);
      } catch (e) { fail(e instanceof DOMException && e.name === 'QuotaExceededError' ? 'Device storage quota exceeded. No files were added. Free space and retry.' : 'Local file storage failed. No files were added. Check available device space and retry.'); }
    };
  });
  notifyFiles(scope);
}
export async function readProjectFile(scope: FileScope, id: string): Promise<StoredFile> {
  return transaction('readonly', (store, done, fail) => {
    const request = store.get([fileScopeKey(scope), id]);
    request.onsuccess = () => request.result ? done(request.result) : fail('This file is no longer available in this project. Refresh the file list.');
  });
}
export async function removeProjectFile(scope: FileScope, id: string): Promise<void> {
  await transaction<void>('readwrite', (store, done) => { store.delete([fileScopeKey(scope), id]); done(undefined); });
  notifyFiles(scope);
}
// Downloads are deliberately inert. HTML, SVG, scripts and documents are never
// opened in an app-origin tab, embedded or interpreted by this application.
export function downloadProjectFile(file: StoredFile): () => void {
  const url = URL.createObjectURL(new Blob([file.blob], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url; link.download = file.name.replace(/[\\/\u0000-\u001f]/g, '_') || 'download';
  document.body.appendChild(link); link.click(); link.remove();
  const timer = setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return () => { clearTimeout(timer); URL.revokeObjectURL(url); };
}
