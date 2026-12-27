import type { Day } from './youtube-data';
import type { Auth, Entity } from './youtube-api';

interface Snapshot {
  info: Entity;
  list: Entity[];
  days: Day[];
}
export function readSessions(client: string) {
  const prefix = 'schizosync.youtube.read.v1:' + client + ':';
  function get(key: string) {
    try {
      return sessionStorage.getItem(prefix + key);
    } catch {
      return null;
    }
  }
  function set(key: string, value?: string) {
    try {
      if (value) sessionStorage.setItem(prefix + key, value);
      else sessionStorage.removeItem(prefix + key);
    } catch {
      /* Storage disabled or full. Keep the in-memory session. */
    }
  }
  function remove(id: string) {
    set('snapshot:' + id);
    set('channel:' + id);
    if (get('active') === id) set('active');
  }
  return {
    remove,
    expire: (id: string) => set('channel:' + id),
    cache({ info, list, days }: Snapshot) {
      set('snapshot:' + info.id, JSON.stringify({ info, list: list.slice(0, 50), days }));
    },
    snapshot(id: string): Snapshot | undefined {
      try {
        const data = JSON.parse(get('snapshot:' + id) ?? 'null');
        if (
          data?.info?.id === id &&
          data.info.counts?.at > Date.now() - 30 * 86400000 &&
          Array.isArray(data.list) &&
          Array.isArray(data.days)
        )
          return { info: data.info, list: data.list, days: data.days };
      } catch {
        /* Ignore invalid cached data. */
      }
      set('snapshot:' + id);
      return;
    },
    active: () => get('active'),
    select: (id: string) => set('active', id),
    save(id: string, { token, until }: Auth) {
      set('channel:' + id);
      if (token && until > Date.now()) set('channel:' + id, JSON.stringify({ token, until }));
    },
    read(id: string): Auth | undefined {
      const raw = get('channel:' + id);
      if (raw === null) return;
      try {
        const { token, until } = JSON.parse(raw);
        if (typeof token === 'string' && token && Number.isFinite(until) && until > Date.now())
          return { token, until };
      } catch {
        /* Discard invalid entries. */
      }
      set('channel:' + id);
      if (!get('snapshot:' + id) && get('active') === id) set('active');
      return;
    },
  };
}
