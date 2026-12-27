import type { Kind } from './workspace';

export interface LocalHandle extends FileSystemFileHandle {
  queryPermission(): Promise<PermissionState>;
  requestPermission(): Promise<PermissionState>;
}
interface Picker {
  showOpenFilePicker?: (options: {
    multiple: boolean;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<LocalHandle[]>;
}
const picker = globalThis as Picker;
export const canRemember =
  typeof picker.showOpenFilePicker === 'function' && !!globalThis.isSecureContext;
const filters: Record<Kind, Record<string, string[]>> = {
  video: { 'video/*': ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v'] },
  cover: { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'], 'image/webp': ['.webp'] },
  srt: { 'text/plain': ['.srt'] },
};
export async function chooseMedia(description: string, kind?: Kind) {
  const accept = kind
    ? filters[kind]
    : {
        ...filters.video,
        ...filters.cover,
        ...filters.srt,
        'application/json': ['.json'],
        'application/octet-stream': ['.yml', '.yaml'],
      };
  const handles = await picker.showOpenFilePicker!({
    multiple: !kind,
    types: [{ description, accept }],
  });
  return Promise.all(handles.map(async (handle) => ({ handle, file: await handle.getFile() })));
}
export interface Reference {
  handle: LocalHandle;
  name: string;
  size: number;
  modified: number;
}
export function reference(handle: LocalHandle, file: File): Reference {
  return { handle, name: file.name, size: file.size, modified: file.lastModified };
}
export async function recover(ref: Reference, request: boolean) {
  const permission = await (request
    ? ref.handle.requestPermission()
    : ref.handle.queryPermission());
  if (permission === 'prompt') return 'prompt';
  if (permission !== 'granted') return;
  const file = await ref.handle.getFile();
  if (file.name === ref.name && file.size === ref.size && file.lastModified === ref.modified)
    return file;
  return;
}
let db: Promise<IDBDatabase> | undefined;
function open() {
  return (db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('schizosync-local-media', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('references');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  }));
}
export async function mediaRef(key: string, change?: Reference | null) {
  const database = await open();
  return new Promise<Reference | undefined>((resolve, reject) => {
    const tx = database.transaction('references', change === undefined ? 'readonly' : 'readwrite');
    const store = tx.objectStore('references');
    const req =
      change === undefined
        ? store.get(key)
        : change === null
          ? store.delete(key)
          : store.put(change, key);
    tx.oncomplete = () => resolve(change === undefined ? req.result : undefined);
    tx.onabort = () => reject(tx.error);
  });
}
