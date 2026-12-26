import { empty, restore, type Workspace } from './workspace';
export interface WorkspaceRepository {
  load(): Promise<Workspace>;
  save(data: Workspace): Promise<void>;
}
export class BrowserRepository implements WorkspaceRepository {
  private db?: IDBDatabase;
  private revision = 0;
  async load() {
    const db = (this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('britodev-social-manager', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('local');
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => reject();
    }));
    const tx = db.transaction('local');
    const req = tx.objectStore('local').get('workspace');
    const row = await new Promise<{ revision: number; data: unknown } | undefined>(
      (resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject();
      },
    );
    this.revision = row?.revision ?? 0;
    return row ? restore(row.data) : empty();
  }
  save(data: Workspace) {
    const snapshot = structuredClone(data);
    return new Promise<void>((resolve, reject) => {
      if (!this.db) return reject();
      const tx = this.db.transaction('local', 'readwrite');
      const store = tx.objectStore('local');
      const req = store.get('workspace');
      req.onsuccess = () => {
        if ((req.result?.revision ?? 0) !== this.revision) {
          tx.abort();
          return;
        }
        store.put({ revision: this.revision + 1, data: snapshot }, 'workspace');
      };
      tx.oncomplete = () => {
        this.revision++;
        resolve();
      };
      tx.onabort = () => reject();
    });
  }
}
