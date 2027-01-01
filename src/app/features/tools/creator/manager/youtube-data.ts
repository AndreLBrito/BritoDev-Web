export interface Counts {
  views?: number;
  subs?: number;
  likes?: number;
  comments?: number;
}
export interface Sample extends Counts {
  at: number;
}
export const windows = [12, 24, 48, 168, 720];
export const measures = [
  'views',
  'engagedViews',
  'estimatedMinutesWatched',
  'averageViewDuration',
  'averageViewPercentage',
  'subscribersGained',
  'subscribersLost',
  'likes',
  'dislikes',
  'comments',
  'shares',
  'videosAddedToPlaylists',
  'videosRemovedFromPlaylists',
] as const;
export type Day = { day: string } & Record<(typeof measures)[number], number>;
export function shift(day: string, count: number) {
  return new Date(Date.parse(day) + count * 86400000).toISOString().slice(0, 10);
}
export function pacific() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' }).format(new Date());
}
export function sampleHistory(history: Sample[], current: Sample) {
  const list = history.filter((s) => s.at < current.at && current.at - s.at <= 720 * 3600000);
  if (!list.length || current.at - list[list.length - 1].at >= 900000) list.push(current);
  let last = -Infinity;
  return list.filter((s) => {
    const age = (current.at - s.at) / 3600000;
    const spacing = age > 168 ? 3 : age > 48 ? 1 : age > 14 ? 0.5 : 0.25;
    if (s.at - last < spacing * 3600000) return false;
    last = s.at;
    return true;
  });
}
export function differences(history: Sample[], current: Sample) {
  return windows.map((hours) => {
    const target = current.at - hours * 3600000;
    const sample = history
      .filter((s) => Math.abs(s.at - target) <= Math.min(hours * 0.05, 2) * 3600000)
      .sort((a, b) => Math.abs(a.at - target) - Math.abs(b.at - target))[0];
    const diff = (k: keyof Counts) =>
      sample?.[k] != null && current[k] != null ? current[k] - sample[k] : undefined;
    return {
      hours,
      at: sample?.at,
      views: diff('views'),
      subs: diff('subs'),
      likes: diff('likes'),
      comments: diff('comments'),
    };
  });
}
export function summarize(
  rows: Day[],
  days: number,
  end = rows.at(-1)?.day,
  totals?: Partial<Day>,
) {
  if (!end) return;
  const start = shift(end, 1 - days);
  const items = rows.filter((r) => r.day >= start && r.day <= end);
  if (!items.length) return;
  const sum = (k: (typeof measures)[number]) => totals?.[k] ?? items.reduce((s, r) => s + r[k], 0);
  const gained = sum('subscribersGained'),
    lost = sum('subscribersLost');
  return {
    start,
    end,
    items,
    views: sum('views'),
    engaged: sum('engagedViews'),
    hours: sum('estimatedMinutesWatched') / 60,
    gained,
    lost,
    net: gained - lost,
    interactions: sum('likes') + sum('comments') + sum('shares'),
    likes: sum('likes'),
    dislikes: sum('dislikes'),
    comments: sum('comments'),
    shares: sum('shares'),
    added: sum('videosAddedToPlaylists'),
    removed: sum('videosRemovedFromPlaylists'),
    peak: Math.max(1, ...items.map((r) => r.views)),
  };
}
export function scheduleInstant(date: string, zone: string) {
  if (/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(date)) return Date.parse(date);
  if (!date || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(date)) return NaN;
  const local = Date.parse(date + 'Z');
  if (!Number.isFinite(local)) return NaN;
  try {
    const formatter = new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone,
      dateStyle: 'short',
      timeStyle: 'short',
      hourCycle: 'h23',
    });
    const formatted = (instant: number) => formatter.format(instant).replace(' ', 'T');
    const candidates = [-86400000, 0, 86400000].map((delta) => {
      const sample = local + delta;
      return local - (Date.parse(formatted(sample) + 'Z') - sample);
    });
    const matches = [...new Set(candidates.filter((instant) => formatted(instant) === date))];
    return matches.length === 1 ? matches[0] : NaN;
  } catch {
    return NaN;
  }
}

export function metadata(
  title: string,
  description: string,
  privacy: string,
  kids: string,
  date: string,
  now = Date.now(),
  zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
) {
  if (
    !title.trim() ||
    title.length > 100 ||
    /[<>]/.test(title + description) ||
    new TextEncoder().encode(description).length > 5000 ||
    !['yes', 'no'].includes(kids) ||
    !['public', 'private', 'unlisted', 'schedule'].includes(privacy)
  )
    throw Error('invalid');
  if (privacy === 'public' && date) throw Error('date');
  const scheduled = privacy === 'schedule';
  const instant = scheduled ? scheduleInstant(date, zone) : NaN;
  if (scheduled && !(instant > now + 60000)) throw Error('date');
  return {
    snippet: { title: title.trim(), description, categoryId: '22' },
    status: {
      privacyStatus: scheduled ? 'private' : privacy,
      selfDeclaredMadeForKids: kids === 'yes',
      ...(scheduled ? { publishAt: new Date(instant).toISOString() } : {}),
    },
  };
}

export function intervalDays(from: string, to: string, min: string, max: string) {
  const n = 1 + (Date.parse(to) - Date.parse(from)) / 86400000;
  return from >= min && to <= max && Number.isInteger(n) && n >= 1 && n <= 365 ? n : 0;
}
export function csv(rows: object[]) {
  const fields = Object.keys(rows[0] ?? {});
  const cell = (v: unknown) => {
    const text = String(v ?? '');
    return (
      '"' +
      (typeof v === 'string' && /^[\s]*[=+@-]/.test(text) ? "'" : '') +
      text.replaceAll('"', '""') +
      '"'
    );
  };
  return (
    '\ufeff' +
    [fields, ...rows.map((row) => fields.map((k) => Reflect.get(row, k)))]
      .map((r) => r.map(cell).join(','))
      .join('\r\n')
  );
}

export function totalLikes(videos: { id: string; counts: Counts }[], incomplete: boolean) {
  if (incomplete) return;
  const seen = new Set<string>();
  let total = 0;
  for (const video of videos) {
    if (seen.has(video.id)) continue;
    if (video.counts.likes == null) return;
    seen.add(video.id);
    total += video.counts.likes;
  }
  return total;
}
