import { parseDocument, stringify } from 'yaml';
export const networks = ['YouTube', 'TikTok', 'Instagram', 'Facebook'] as const;
export type Network = (typeof networks)[number];
export const keys = ['titulo', 'descricao', 'hashtags', 'data'] as const;
export type Fields = Record<(typeof keys)[number], string>;
export type Plan = Fields & {
  perfil?: string;
  redes: Partial<Record<Network, Partial<Fields> & { destino?: string }>>;
};
export function blank(): Plan {
  return {
    titulo: '',
    descricao: '',
    hashtags: '',
    data: '',
    redes: { YouTube: {}, TikTok: {}, Instagram: {}, Facebook: {} },
  };
}
export const example: Plan = {
  ...blank(),
  titulo: 'O que é conhecimento?',
  descricao: 'O que sabemos de verdade?\nCompartilhe sua opinião.',
  hashtags: '#filosofia #conhecimento',
  redes: { ...blank().redes, TikTok: { descricao: 'Como você sabe que algo é verdade?' } },
};

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
  return value as Record<string, unknown>;
}
function fields(source: Record<string, unknown>, root = false) {
  const result: Partial<Fields> = {};
  for (const [k, v] of Object.entries(source)) {
    if (root && k === 'redes') continue;
    if (k === (root ? 'perfil' : 'destino')) {
      if (typeof v !== 'string' || !v.trim()) throw Error();
      Object.assign(result, { [k]: v.trim() });
      continue;
    }
    const key = k as keyof Fields;
    if (!keys.includes(key) || typeof v !== 'string') throw Error();
    if (
      key === 'data' &&
      v &&
      (!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d$/.test(v) ||
        !Number.isFinite(Date.parse(v)) ||
        new Date(v.slice(0, 10)).toISOString().slice(0, 10) !== v.slice(0, 10) ||
        Number(v.slice(11, 13)) > 23)
    )
      throw Error();
    result[key] = key === 'data' ? v.replace(' ', 'T') : v.trimEnd();
  }
  return result;
}
export function readPlan(text: string): Plan {
  if (text.length > 100000) throw Error();
  const doc = parseDocument(
    text.replace(
      /^( *hashtags:)[ \t]+(#[^\r\n]*)/gm,
      (_, key, value) => key + ' ' + JSON.stringify(value),
    ),
    { schema: 'failsafe', strict: true },
  );
  if (doc.errors.length || doc.warnings.length) throw Error();
  const source = object(doc.toJS({ maxAliasCount: 0 }));
  if (!Object.keys(source).length) throw Error();
  const plan = { ...blank(), ...fields(source, true) };
  if (Object.hasOwn(source, 'redes')) {
    plan.redes = {};
    const entries = Array.isArray(source['redes'])
      ? source['redes'].map((k) => [k, {}])
      : Object.entries(object(source['redes']));
    for (const [k, v] of entries) {
      const name = networks.find(
        (n) => typeof k === 'string' && n.toLowerCase() === k.toLowerCase(),
      );
      if (!name || plan.redes[name]) throw Error();
      plan.redes[name] = fields(object(v));
    }
    if (!Object.keys(plan.redes).length) throw Error();
  }
  return plan;
}
export function serialize(plan: Plan, json = false) {
  return json
    ? JSON.stringify(plan, null, 2)
    : stringify(plan, { lineWidth: 0, schema: 'failsafe' });
}
export function content(plan: Plan, network: Network) {
  const f = { ...plan, ...plan.redes[network] };
  return {
    title: f.titulo,
    caption: [network === 'YouTube' ? '' : f.titulo, f.descricao, f.hashtags]
      .filter(Boolean)
      .join('\n\n'),
    date: f.data,
  };
}
const utc = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
export function calendar(input: Plan | Plan[]) {
  const events = (Array.isArray(input) ? input : [input]).flatMap((plan) =>
    networks.flatMap((n) => {
      const { title, date } = content(plan, n);
      if (!plan.redes[n] || !date) return [];
      const summary = (n + ' · ' + title)
        .replaceAll('\\', '\\\\')
        .replace(/[,;]/g, '\\$&')
        .replace(/[\r\n]+/g, '\\n');
      return [
        'BEGIN:VEVENT',
        'UID:' + crypto.randomUUID() + '@britodev.com.br',
        'DTSTAMP:' + utc(new Date()),
        'DTSTART:' + utc(new Date(date)),
        'DURATION:PT15M',
        'SUMMARY:' + summary,
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'DESCRIPTION:' + summary,
        'TRIGGER:-PT10M',
        'END:VALARM',
        'END:VEVENT',
      ];
    }),
  );
  if (!events.length) return '';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BritoDev//Creator//PT',
    ...events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
