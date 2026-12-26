import { z } from 'zod';
import type { Plan, Network } from '../plan';

export const stages = ['draft', 'planned', 'sent', 'scheduled', 'published', 'failed'] as const;
export const kinds = ['video', 'cover', 'srt'] as const;
export type Kind = (typeof kinds)[number];
export type Stage = (typeof stages)[number];
const network = z.enum(['YouTube', 'Instagram', 'TikTok', 'Facebook']);
const text = z.string();
const id = z.uuid();
const date = text.refine(
  (s) =>
    !s ||
    (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s.slice(0, 10)).toISOString().slice(0, 10) === s.slice(0, 10)),
);
const fields = z.strictObject({ titulo: text, descricao: text, hashtags: text, data: date });
const channel = z.strictObject({
  id,
  name: text.trim().min(1),
  network,
  description: text,
  tags: text,
  time: z.union([z.literal(''), z.iso.time({ precision: -1 })]),
  language: text,
  visibility: text,
  archived: z.boolean(),
});
const profile = z.strictObject({
  id,
  name: text.trim().min(1),
  archived: z.boolean(),
  channels: z.array(channel),
  links: text.default(''),
  time: channel.shape.time.default(''),
  language: text.default(''),
  visibility: text.default(''),
  templates: z.array(z.strictObject({ name: text, body: text })),
  tags: z.array(text),
  description: text,
  hashtags: text,
});
const item = z.strictObject({
  id,
  profile: text,
  plan: fields.extend({
    perfil: text.optional(),
    redes: z.partialRecord(network, fields.partial().extend({ destino: text.optional() })),
  }),
  files: z.strictObject({ video: text, cover: text, srt: text }),
  states: z.partialRecord(network, z.enum(stages)),
  updated: text,
});
const event = z.strictObject({
  post: id,
  profile: text,
  title: text,
  network,
  target: text,
  stage: z.enum(stages),
  at: text,
  note: text,
});
const schema = z.strictObject({
  version: z.literal(1),
  languages: z.array(text).default([]),
  active: text,
  profiles: z.array(profile),
  posts: z.array(item),
  events: z.array(event),
});
export type Workspace = z.infer<typeof schema>;
export type Profile = z.infer<typeof profile>;
export type Channel = z.infer<typeof channel>;
export type Post = z.infer<typeof item>;
export const empty = (): Workspace => ({
  version: 1,
  languages: [],
  active: '',
  profiles: [],
  posts: [],
  events: [],
});
export const createProfile = (name: string): Profile => ({
  id: crypto.randomUUID(),
  name: name.trim(),
  channels: [],
  links: '',
  time: '',
  language: '',
  visibility: '',
  templates: [],
  tags: [],
  description: '',
  hashtags: '',
  archived: false,
});
export const createChannel = (network: Network, name: string): Channel => ({
  id: crypto.randomUUID(),
  name: name.trim(),
  network,
  description: '',
  tags: '',
  time: '',
  language: '',
  visibility: '',
  archived: false,
});
export const normalized = (s: string) => s.trim().toLowerCase();
export function restore(value: unknown) {
  const w = schema.parse(value);
  const ids = new Set<string>();
  function unique(k: string) {
    if (ids.has(k)) throw Error();
    ids.add(k);
  }
  for (const p of w.profiles) {
    unique(p.id);
    unique('profile:' + normalized(p.name));
    for (const c of p.channels) {
      unique(c.id);
      unique(p.id + c.network + normalized(c.name));
    }
  }
  if (w.active && !w.profiles.some((p) => p.id === w.active && !p.archived)) throw Error();
  for (const post of w.posts) {
    unique(post.id);
    const p = w.profiles.find((x) => x.id === post.profile);
    if ((post.profile && !p) || !Object.keys(post.plan.redes).length) throw Error();
    for (const [n, state] of Object.entries(post.states)) {
      const selected = post.plan.redes[n as Network];
      if (
        !selected ||
        (state !== 'draft' &&
          !p?.channels.some((c) => c.network === n && c.id === selected.destino))
      )
        throw Error();
    }
  }
  return w;
}

export function resolveProfile(w: Workspace, ref?: string) {
  return ref
    ? w.profiles.find(
        (p) => !p.archived && (p.id === ref || normalized(p.name) === normalized(ref)),
      )
    : undefined;
}
export function destination(post: Post, p: Profile | undefined, n: Network) {
  return p?.id === post.profile
    ? p?.channels.find(
        (c) =>
          c.network === n && c.id === post.plan.redes[n]?.destino && !c.archived && !p.archived,
      )
    : undefined;
}
export function createPost(plan: Plan, p?: Profile): Post {
  const copy = structuredClone(plan);
  if (p) {
    copy.perfil = p.id;
    for (const c of p.channels) {
      const config = copy.redes[c.network];
      if (
        config?.destino &&
        !c.archived &&
        (c.id === config.destino || normalized(c.name) === normalized(config.destino))
      )
        config.destino = c.id;
    }
  }
  return {
    id: crypto.randomUUID(),
    profile: p?.id ?? '',
    plan: copy,
    files: { video: '', cover: '', srt: '' },
    states: {},
    updated: new Date().toISOString(),
  };
}
export function effective(post: Post, p: Profile | undefined, n: Network) {
  const c = destination(post, p, n),
    base = post.plan,
    override = base.redes[n];
  return {
    titulo: base.titulo,
    descricao:
      base.descricao || [c?.description || p?.description, p?.links].filter(Boolean).join('\n\n'),
    hashtags: base.hashtags || c?.tags || p?.hashtags || '',
    data: base.data,
    ...override,
  };
}
export function record(w: Workspace, post: Post, n: Network, stage: Stage, note: string) {
  const p = w.profiles.find((x) => x.id === post.profile),
    c = destination(post, p, n),
    f = effective(post, p, n);
  if (
    !p ||
    !c ||
    !f.titulo.trim() ||
    (['planned', 'scheduled'].includes(stage) && !f.data) ||
    (stage === 'failed' && !note.trim())
  )
    return false;
  if (post.states[n] === stage) return false;
  post.states[n] = stage;
  w.events.unshift({
    post: post.id,
    profile: p.id,
    target: c.name,
    title: f.titulo,
    at: new Date().toISOString(),
    network: n,
    stage,
    note,
  });
  return true;
}
export function localDay(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
export function dates(anchor: Date, week: boolean) {
  const d = new Date(anchor.getFullYear(), anchor.getMonth(), week ? anchor.getDate() : 1, 12);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: week ? 7 : 42 }, () => {
    const day = new Date(d);
    d.setDate(d.getDate() + 1);
    return day;
  });
}

export function groupFiles(files: File[]) {
  type Group = Partial<Record<Kind | 'plan', File>>;
  const groups = new Map<string, Group>();
  for (const f of files) {
    const key = normalized(f.name.replace(/\.[^.]+$/, ''));
    const k =
      f.type.startsWith('video/') || /\.(mov|mkv|mp4|webm)$/i.test(f.name)
        ? 'video'
        : /\.(png|jpe?g|webp)$/i.test(f.name)
          ? 'cover'
          : /\.srt$/i.test(f.name)
            ? 'srt'
            : /\.(ya?ml|json)$/i.test(f.name)
              ? 'plan'
              : null;
    const group = groups.get(key) ?? {};
    if (!key || !k || group[k]) throw Error();
    group[k] = f;
    groups.set(key, group);
  }
  return Array.from(groups.values(), (g) => {
    if (!g.video) throw Error();
    return { ...g, video: g.video };
  });
}
