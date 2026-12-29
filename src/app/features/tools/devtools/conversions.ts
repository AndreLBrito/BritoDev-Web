export type Row = Record<string, unknown>;
export const print = (value: unknown) => JSON.stringify(value, null, 2);
export function rows(v: unknown): Row[] {
  const a = Array.isArray(v) ? v : [v];
  if (!a.length || a.some((x) => !x || typeof x !== 'object' || Array.isArray(x))) throw Error();
  return a;
}
export const columns = (a: Row[]) => [...new Set(a.flatMap((x) => Object.keys(x)))];
const value = (v: unknown) =>
  v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
export function csv(a: Row[]) {
  const keys = columns(a);
  return [keys, ...a.map((r) => keys.map((k) => (Object.hasOwn(r, k) ? value(r[k]) : '')))]
    .map((row) =>
      row.map((s) => '"' + s.replace(/^[\s]*[=+@-]/, "'$&").replaceAll('"', '""') + '"').join(','),
    )
    .join('\r\n');
}
async function parse(s: string) {
  const { parse } = await import('csv-parse/browser/esm/sync');
  return rows(
    parse(s, {
      delimiter: s.split('\n')[0].includes('\t') ? '\t' : ',',
      columns: true,
      bom: true,
      skip_empty_lines: true,
    }),
  );
}
export function casing(s: string, mode: string) {
  const words =
    s
      .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  if (['snake', 'constant', 'kebab', 'columns'].includes(mode))
    return mode === 'constant'
      ? words.join('_').toUpperCase()
      : words.join(mode === 'kebab' ? '-' : '_');
  return words
    .map((w, i) => (!i && mode === 'camel' ? w : w[0].toUpperCase() + w.slice(1)))
    .join(mode === 'title' ? ' ' : '');
}
const quote = (s: string) => "'" + s.replaceAll("'", "''") + "'";
const ident = (k: string) => '"' + k.replaceAll('"', '""') + '"';
export function sql(op: string, a: Row[], table: string, id: string) {
  const keys = columns(a),
    name = ident(table);
  if (!keys.length || !table.trim()) throw Error();
  const literal = (v: unknown) =>
    v == null
      ? 'NULL'
      : typeof v === 'number' || typeof v === 'boolean'
        ? String(v)
        : quote(value(v));
  if (op === 'create')
    return (
      'CREATE TABLE ' +
      name +
      ' (\n' +
      keys
        .map(
          (k) => ident(k) + ' ' + (a.every((r) => typeof r[k] === 'number') ? 'NUMERIC' : 'TEXT'),
        )
        .join(',\n') +
      '\n);'
    );
  if (op === 'update')
    return a
      .map((r) => {
        const fields = Object.keys(r).filter((k) => k !== id);
        if (!Object.hasOwn(r, id) || r[id] == null || typeof r[id] === 'object' || !fields.length)
          throw Error();
        return (
          'UPDATE ' +
          name +
          ' SET ' +
          fields.map((k) => ident(k) + ' = ' + literal(r[k])).join(', ') +
          ' WHERE ' +
          ident(id) +
          ' = ' +
          literal(r[id]) +
          ';'
        );
      })
      .join('\n');
  return (
    'INSERT INTO ' +
    name +
    ' (' +
    keys.map(ident).join(', ') +
    ') VALUES\n' +
    a
      .map(
        (r) => '(' + keys.map((k) => literal(Object.hasOwn(r, k) ? r[k] : null)).join(', ') + ')',
      )
      .join(',\n') +
    ';'
  );
}
function typescript(value: unknown) {
  const names = new Set<string>();
  const declarations: string[] = [];
  function infer(values: unknown[], hint: string): string {
    const types = new Set<string>();
    const objects: Row[] = [];
    const elements: unknown[] = [];
    let array = false;
    for (const v of values) {
      if (Array.isArray(v)) {
        array = true;
        for (const item of v) elements.push(item);
      } else if (v === null) types.add('null');
      else if (typeof v === 'object') objects.push(v as Row);
      else types.add(typeof v);
    }
    if (objects.length) {
      const base = casing(hint, 'pascal').replace(/^[0-9]/, '_$&') || 'Item';
      let name = base;
      for (let n = 2; names.has(name) || name === 'Array'; n++) name = base + n;
      names.add(name);
      types.add(name);
      const fields = new Map<string, unknown[]>();
      for (const obj of objects)
        for (const [k, v] of Object.entries(obj)) {
          if (!fields.has(k)) fields.set(k, []);
          fields.get(k)!.push(v);
        }
      const index = declarations.push('') - 1;
      const props = Array.from(fields, ([k, samples]) => {
        const key = /^[a-zA-Z_$][\w$]*$/.test(k) ? k : JSON.stringify(k);
        return (
          '  ' + key + (samples.length < objects.length ? '?' : '') + ': ' + infer(samples, k) + ';'
        );
      });
      declarations[index] = 'export interface ' + name + ' {\n' + props.join('\n') + '\n}';
    }
    if (array) {
      const t = infer(elements, hint);
      types.add(t.includes(' | ') ? 'Array<' + t + '>' : t + '[]');
    }
    return [...types].join(' | ') || 'unknown';
  }
  if (value === null || typeof value !== 'object') throw Error();
  if (Array.isArray(value)) names.add('Root');
  const type = infer([value], 'Item');
  if (Array.isArray(value)) declarations.unshift('export type Root = ' + type + ';');
  return declarations.join('\n\n');
}
function csharpNumberType(value: number) {
  if (Number.isInteger(value) && value >= -2147483648 && value <= 2147483647) return 'int';
  if (Number.isSafeInteger(value)) return 'long';
  return Math.abs(value) >= 1e-28 && Math.abs(value) < 7.922816251426434e28 ? 'decimal' : 'double';
}

export function model(mode: string, r: Row) {
  if (mode === 'ts') return typescript(r);
  const props = Object.entries(r).map(([k, v]) => {
    const type =
      typeof v === 'string'
        ? 'string?'
        : typeof v === 'boolean'
          ? 'bool'
          : typeof v === 'number'
            ? csharpNumberType(v)
            : 'object?';
    return type + ' ' + (casing(k, 'pascal').replace(/^(\d)/, '_$1') || 'Field');
  });
  if (mode === 'record') return 'public record Item(' + props.join(', ') + ');';
  return (
    'public class Item' +
    ' {\n' +
    props.map((p) => '  ' + ('public ' + p + ' { get; set; }')).join('\n') +
    '\n}'
  );
}
function schema(v: unknown): unknown {
  if (Array.isArray(v)) return { type: 'array', items: v.length ? schema(v[0]) : {} };
  if (v && typeof v === 'object')
    return {
      type: 'object',
      properties: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, schema(x)])),
    };
  return { type: v === null ? 'null' : typeof v };
}
async function xml(s: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(s)) throw Error();
  const { XMLParser, XMLValidator } = await import('fast-xml-parser');
  if (XMLValidator.validate(s) !== true) throw Error();
  return new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    processEntities: false,
  }).parse(s);
}
export async function convert(op: string, s: string, x: string, y: string) {
  if (op === 'json' || op === 'bulk' || op === 'duplicates') {
    const a = await parse(s);
    if (op === 'duplicates') {
      const seen = new Set();
      return print(
        a.filter((r) => {
          const key = JSON.stringify(r);
          if (seen.has(key)) return true;
          seen.add(key);
          return false;
        }),
      );
    }
    return op === 'json' ? print(a) : sql(op, a, x, y);
  }
  if (['fromxml', 'invoice', 'xcs'].includes(op)) {
    const v = await xml(s);
    return op === 'xcs' ? model('cs', rows(Object.values(v).at(-1))[0]) : print(v);
  }
  if (op === 'fromyaml') return print((await import('yaml')).parse(s, { maxAliasCount: 30 }));
  if (op === 'dxml' || op === 'djson' || op === 'diff') {
    const normalize = async (v: string) =>
      op === 'diff' ? v : print(op === 'dxml' ? await xml(v) : JSON.parse(v));
    const { diffLines } = await import('diff');
    const changes = diffLines(await normalize(s), await normalize(x), { timeout: 1200 });
    if (!changes) throw Error();
    return changes
      .map((c) =>
        c.value
          .replace(/\n$/, '')
          .split('\n')
          .map((l) => (c.added ? '+ ' : c.removed ? '- ' : '  ') + l)
          .join('\n'),
      )
      .join('\n');
  }
  if (op === 'scs') {
    const match = s.match(/create\s+table\s+\S+?\s*\(([\s\S]+)\)\s*;?$/i);
    if (!match) throw Error();
    return model(
      'cs',
      Object.fromEntries(
        match[1]
          .replace(/\([\d, ]+\)/g, '')
          .split(',')
          .map((l) => l.trim().split(/\s+/))
          .filter(([k]) => !/^(constraint|primary|foreign|unique|check)$/i.test(k))
          .map(([k, t]) => [
            k,
            /numeric|float|decimal/i.test(t)
              ? 0.5
              : /int/i.test(t)
                ? 0
                : /bool|bit/i.test(t)
                  ? true
                  : '',
          ]),
      ),
    );
  }
  const v = JSON.parse(s);
  switch (op) {
    case 'path':
      return print((await import('jsonpath-plus')).JSONPath({ path: x, json: v, eval: false }));
    case 'yaml':
      return (await import('yaml')).stringify(v);
    case 'xml':
      return new (await import('fast-xml-parser')).XMLBuilder({
        format: true,
        ignoreAttributes: false,
      }).build({ root: v });
    case 'csv':
      return csv(rows(v));
    case 'schema':
      return print(schema(v));
    case 'create':
    case 'update':
    case 'insert':
      return sql(op, rows(v), x, y);
    case 'qs':
      return new URLSearchParams(v).toString();
    case 'tree':
    case 'table':
      return print(v);
    default:
      return op === 'ts' ? typescript(v) : model(op, rows(v)[0]);
  }
}
