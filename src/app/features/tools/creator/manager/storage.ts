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

export class ServerRepository implements WorkspaceRepository {
  admin = false;
  account = '';
  revision = 0;
  pending = 0;
  private queue = Promise.resolve();
  async load() {
    const response = await fetch('/api/workspace', { redirect: 'error' });
    if (!response.ok) throw Error(String(response.status));
    const row = await response.json();
    this.admin = row.admin === true;
    this.account = row.account;
    this.revision = row.revision;
    return row.data ? restore(row.data) : empty();
  }
  async refresh(accept: (data: Workspace) => boolean) {
    const revision = this.revision;
    if (this.pending || !this.account) return;
    const response = await fetch('/api/workspace', { redirect: 'error', cache: 'no-store' });
    if (!response.ok) return;
    const row = await response.json();
    if (
      this.pending ||
      this.revision !== revision ||
      row.account !== this.account ||
      row.revision <= revision ||
      !row.data
    )
      return;
    if (accept(restore(row.data))) this.revision = row.revision;
  }

  save(workspace: Workspace) {
    const data = structuredClone(workspace);
    this.pending++;
    const write = this.queue.then(async () => {
      const response = await fetch('/api/workspace', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-SchizoSync': '1' },
        body: JSON.stringify({ account: this.account, revision: this.revision, data }),
        redirect: 'error',
        keepalive: JSON.stringify(data).length < 20000,
      });
      if (!response.ok) throw Error(String(response.status));
      this.revision = (await response.json()).revision;
    });
    this.queue = write.catch(() => undefined);
    return write.finally(() => this.pending--);
  }
}
