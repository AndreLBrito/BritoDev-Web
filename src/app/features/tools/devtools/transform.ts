import { parseTree, type ParseError } from 'jsonc-parser';

export type DocumentKind = 'cpf' | 'cnpj' | 'cep';
const patterns = {
  cpf: /^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/,
  cnpj: /^(?:[A-Z0-9]{12}\d{2}|[A-Z0-9]{2}\.[A-Z0-9]{3}\.[A-Z0-9]{3}\/[A-Z0-9]{4}-\d{2})$/,
  cep: /^\d{5}-?\d{3}$/,
};
function digit(base: string, cpf: boolean) {
  let sum = 0;
  for (let i = 0; i < base.length; i++) {
    const weight = cpf ? base.length + 1 - i : 2 + ((base.length - i - 1) % 8);
    sum += (base.charCodeAt(i) - 48) * weight;
  }
  return sum % 11 < 2 ? 0 : 11 - (sum % 11);
}
function complete(base: string, cpf: boolean) {
  const first = base + digit(base, cpf);
  return first + digit(first, cpf);
}
function mask(kind: DocumentKind, v: string) {
  if (kind === 'cep') return v.slice(0, 5) + '-' + v.slice(5);
  if (kind === 'cpf')
    return v.slice(0, 3) + '.' + v.slice(3, 6) + '.' + v.slice(6, 9) + '-' + v.slice(9);
  return (
    v.slice(0, 2) +
    '.' +
    v.slice(2, 5) +
    '.' +
    v.slice(5, 8) +
    '/' +
    v.slice(8, 12) +
    '-' +
    v.slice(12)
  );
}
export function check(kind: DocumentKind, raw: string, formatted: boolean) {
  const input = raw.trim().toUpperCase();
  if (!patterns[kind].test(input)) throw Error();
  const v = input.replace(/[./-]/g, '');
  if (kind !== 'cep' && (/^(.)\1+$/.test(v) || complete(v.slice(0, -2), kind === 'cpf') !== v))
    throw Error();
  return formatted ? mask(kind, v) : v;
}
export function generate(cpf: boolean, alpha: boolean, formatted: boolean): string {
  const random = crypto.getRandomValues(new Uint32Array(cpf ? 9 : 8));
  const base = Array.from(random, (x, i) =>
    alpha && !cpf
      ? i === 0
        ? String.fromCharCode(65 + (x % 26))
        : (x % 36).toString(36).toUpperCase()
      : String(x % 10),
  ).join('');
  if (cpf && /^(.)\1+$/.test(base)) return generate(cpf, alpha, formatted) as string;
  return check(cpf ? 'cpf' : 'cnpj', complete(base + (cpf ? '' : '0001'), cpf), formatted);
}
export function base64(input: string, decode: boolean) {
  if (decode)
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(atob(input), (c) => c.charCodeAt(0)),
    );
  const data = new TextEncoder().encode(input);
  let out = '';
  for (let i = 0; i < data.length; i += 8192)
    out += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(out);
}
export class JsonSyntaxError extends Error {
  readonly line: number;
  readonly column: number;

  constructor(line: number, column: number) {
    super('Invalid JSON');
    this.line = line;
    this.column = column;
  }
}

// Keep numeric literals and key order intact when changing JSON whitespace.
export function formatJson(input: string, compact: boolean) {
  try {
    JSON.parse(input);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    const issues: ParseError[] = [];
    parseTree(input, issues);
    const lines = input.slice(0, issues[0]?.offset ?? input.length).split(/\r\n|\r|\n/);
    throw new JsonSyntaxError(lines.length, lines.at(-1)!.length + 1);
  }
  let depth = 0,
    quoted = false,
    escape = false,
    out = '',
    previous = '';
  const line = () => (compact ? '' : '\n' + '  '.repeat(depth));
  for (const char of input) {
    if (quoted) {
      out += char;
      if (escape) escape = false;
      else if (char === '\\') escape = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (/\s/.test(char)) continue;
    const close = char === ']' || char === '}';
    if (close) depth--;
    if (previous === '{' || previous === '[' ? !close : close || previous === ',') out += line();
    if (char === '[' || char === '{') depth++;
    out += char === ':' && !compact ? ': ' : char;
    quoted = char === '"';
    previous = char;
    if (depth > 128 || out.length > 4000000) throw Error();
  }
  return out;
}
