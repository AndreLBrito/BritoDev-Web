import type { Auth } from './youtube-api';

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
    set('channel:' + id);
    if (get('active') === id) set('active');
  }
  return {
    remove,
    active: () => get('active'),
    select: (id: string) => set('active', id),
    save(id: string, { token, until }: Auth) {
      remove(id);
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
      remove(id);
      return;
    },
  };
}
