import type { Entity } from './youtube-api';
export interface SavedChannel {
  id: string;
  title: string;
  handle: string;
  photo: string;
  alias: string;
  localId: string;
  updated: number;
}
export function entry(
  info: Entity,
  alias: string,
  localId: string,
  now = Date.now(),
): SavedChannel {
  return {
    id: info.id,
    title: info.title,
    handle: info.handle || '',
    photo: info.photo || '',
    alias: alias.trim().slice(0, 80),
    localId,
    updated: now,
  };
}
export function readDirectory(value: string | null, now = Date.now()): SavedChannel[] {
  try {
    const rows = JSON.parse(value || '[]');
    if (!Array.isArray(rows)) return [];
    const ids = new Set<string>();
    return rows
      .filter((r) => {
        if (
          !r ||
          !['id', 'title', 'handle', 'photo', 'alias', 'localId'].every(
            (k) => typeof r[k] === 'string',
          ) ||
          !r.id ||
          ids.has(r.id) ||
          !Number.isFinite(r.updated) ||
          r.updated > now ||
          now - r.updated >= 30 * 86400000
        )
          return false;
        ids.add(r.id);
        return true;
      })
      .map(({ id, title, handle, photo, alias, localId, updated }) => ({
        id,
        title,
        handle,
        photo,
        alias,
        localId,
        updated,
      }));
  } catch {
    return [];
  }
}
export function upsert(rows: SavedChannel[], next: SavedChannel) {
  if (next.localId && rows.some((r) => r.id !== next.id && r.localId === next.localId))
    throw Error('linked');
  return [...rows.filter((r) => r.id !== next.id), next];
}
export function sameChannel(name: string, info: Pick<Entity, 'id' | 'handle'>) {
  return (
    name.trim() === info.id ||
    (!!info.handle &&
      name.trim().replace(/^@/, '').toLowerCase() === info.handle.replace(/^@/, '').toLowerCase())
  );
}
export function matchesChannel(
  rows: SavedChannel[],
  local: { name: string; id: string } | undefined,
  info: Pick<Entity, 'id' | 'handle'>,
) {
  if (!local) return false;
  const link = rows.find((r) => r.localId === local.id);
  if (link) return link.id === info.id;
  return !rows.some((r) => r.id === info.id && r.localId) && sameChannel(local.name, info);
}
