import { z } from 'zod';
import type { Plan, Network } from '../plan';

export const stages = [
  'draft',
  'planned',
  'sent',
  'scheduled',
  'published',
  'unconfirmed',
  'failed',
] as const;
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
  timezone: text.default(''),
  youtubeDefault: text.default(''),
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
    arquivos: z.partialRecord(z.enum(['video', 'capa', 'srt']), text.min(1).max(4096)).optional(),
    redes: z.partialRecord(
      network,
      fields.partial().extend({
        destino: text.optional(),
        feitoParaCriancas: z.enum(['sim', 'nao']).optional(),
      }),
    ),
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
  url: text.max(2048).optional(),
});
const schema = z.strictObject({
  version: z.literal(1),
  bindings: z.array(z.strictObject({ id: text, alias: text, localId: text })).optional(),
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
export function restoreEditorPost(value: unknown): Post {
  return item.parse(value);
}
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
  timezone: '',
  youtubeDefault: '',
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
    if (
      copy.redes.YouTube &&
      !copy.redes.YouTube.destino &&
      p.channels.some(
        (channel) =>
          channel.id === p.youtubeDefault && channel.network === 'YouTube' && !channel.archived,
      )
    )
      copy.redes.YouTube.destino = p.youtubeDefault;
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
    files: {
      video: mediaName(copy.arquivos?.video),
      cover: mediaName(copy.arquivos?.capa),
      srt: mediaName(copy.arquivos?.srt),
    },
    states: {},
    updated: new Date().toISOString(),
  };
}
function mediaName(path?: string) {
  return path?.split(/[\\/]/).at(-1) || '';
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
export function publicationLink(network: Network, value: string) {
  const hosts: Record<Network, string[]> = {
    YouTube: ['youtube.com', 'youtu.be'],
    Instagram: ['instagram.com'],
    Facebook: ['facebook.com', 'fb.watch'],
    TikTok: ['tiktok.com'],
  };
  if (!value.trim() || value.length > 2048) return;
  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname === '/' ||
      !hosts[network].some((host) => url.hostname === host || url.hostname.endsWith('.' + host))
    )
      return;
    url.hash = '';
    return url.href;
  } catch {
    return;
  }
}

export function record(
  w: Workspace,
  post: Post,
  n: Network,
  stage: Stage,
  note: string,
  url?: string,
) {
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
  const link = url ? publicationLink(n, url) : undefined;
  if (url && (!link || !['scheduled', 'sent', 'published'].includes(stage))) return false;
  if (
    post.states[n] === stage &&
    (!link || w.events.find((e) => e.post === post.id && e.network === n)?.url === link)
  )
    return false;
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
    ...(link ? { url: link } : {}),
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

const value = z.string().trim().min(1).max(5000);
const hashtags = z
  .array(z.string().regex(/^#[\p{L}\p{M}\d_]+$/u))
  .min(1)
  .max(100);
const defaults = {
  descricao: value.optional(),
  hashtags: hashtags.optional(),
  horario: z.iso.time({ precision: -1 }).optional(),
  idioma: z
    .string()
    .regex(/^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})*$/)
    .optional(),
};
const proposal = z.strictObject({
  versao: z.literal(1),
  perfil: value.max(120),
  ...defaults,
  links: z
    .array(z.url({ protocol: /^https$/ }))
    .min(1)
    .max(30)
    .optional(),
  biblioteca: hashtags.optional(),
  modelos: z
    .array(z.strictObject({ nome: value.max(120), texto: value }))
    .max(30)
    .optional(),
  canais: z
    .array(
      z.strictObject({
        rede: network,
        canal: value.max(120),
        ...defaults,
        privacidade: z.enum(['public', 'private', 'unlisted', 'restricted', 'decide']).optional(),
      }),
    )
    .max(50)
    .optional(),
});
export function prepareProfile(db: Workspace, input: unknown) {
  const data = proposal.parse(input);
  const old = db.profiles.find((p) => normalized(p.name) === normalized(data.perfil));
  if (old?.archived) throw Error();
  const p = old ? structuredClone(old) : createProfile(data.perfil);
  const changes: { target: string; field: string; before: string; after: string }[] = [];
  function change(target: string, field: string, before: string, after: string) {
    if (before !== after) changes.push({ target, field, before, after });
    return after;
  }
  if (!old) change(p.name, 'perfil', '', p.name);
  function update(
    item: Channel | Profile,
    d: z.infer<typeof proposal> | NonNullable<z.infer<typeof proposal>['canais']>[number],
    target: string,
  ) {
    if (d.descricao) item.description = change(target, 'descricao', item.description, d.descricao);
    if (d.horario) item.time = change(target, 'horario', item.time, d.horario);
    if (d.idioma) item.language = change(target, 'idioma', item.language, d.idioma);
    if (d.hashtags) {
      const tags = d.hashtags.join(' ');
      if ('network' in item) item.tags = change(target, 'hashtags', item.tags, tags);
      else item.hashtags = change(target, 'hashtags', item.hashtags, tags);
    }
  }
  update(p, data, p.name);
  for (const link of data.links ?? [])
    if (!p.links.split(/\r?\n/).includes(link)) {
      p.links = [p.links, link].filter(Boolean).join('\n');
      change(p.name, 'links', '', link);
    }
  for (const tag of data.biblioteca ?? [])
    if (!p.tags.some((t) => normalized(t) === normalized(tag))) {
      p.tags.push(tag);
      change(p.name, 'biblioteca', '', tag);
    }
  const seen = new Set<string>();
  for (const m of data.modelos ?? []) {
    const key = normalized(m.nome);
    const list = p.templates.filter((t) => normalized(t.name) === key);
    if (list.length > 1 || seen.has(key)) throw Error();
    seen.add(key);
    const body = change(p.name, m.nome, list[0]?.body ?? '', m.texto);
    if (list.length) list[0].body = body;
    else p.templates.push({ name: m.nome, body });
  }
  const handle = (s: string) => normalized(s).replace(/^@/, '').trim();
  seen.clear();
  for (const d of data.canais ?? []) {
    const key = d.rede + handle(d.canal);
    const matches = p.channels.filter(
      (c) => c.network === d.rede && handle(c.name) === handle(d.canal),
    );
    if (!handle(d.canal) || seen.has(key) || matches.length > 1 || matches[0]?.archived)
      throw Error();
    seen.add(key);
    const c = matches[0] ?? createChannel(d.rede, d.canal);
    const target = c.network + ' · ' + c.name;
    if (!matches.length) {
      p.channels.push(c);
      change(target, 'canal', '', c.name);
    }
    update(c, d, target);
    if (d.privacidade) {
      if (
        c.network === 'YouTube'
          ? d.privacidade === 'restricted'
          : ['private', 'unlisted'].includes(d.privacidade)
      )
        throw Error();
      c.visibility = change(target, 'privacidade', c.visibility, d.privacidade);
    }
  }
  return { profile: p, changes, previous: JSON.stringify(old) };
}
