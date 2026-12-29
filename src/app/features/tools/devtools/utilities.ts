import { parse as parseShell } from 'shell-quote';
import { base64 } from './transform';
import { casing, print, convert } from './conversions';
import { minifyMarkup, minifySql } from './minify';
export async function format(op: string, s: string, min: boolean) {
  if (op === 'sql') {
    const formatted = (await import('sql-formatter')).format(s);
    return min ? minifySql(s) : formatted;
  }
  if (min && op === 'html') return minifyMarkup(s);
  if (op === 'pretty') {
    const { XMLBuilder, XMLParser, XMLValidator } = await import('fast-xml-parser');
    if (/<!DOCTYPE|<!ENTITY/i.test(s) || XMLValidator.validate(s) !== true) throw Error();
    if (min) return minifyMarkup(s, true);
    const opts = {
      preserveOrder: true,
      ignoreAttributes: false,
      parseTagValue: false,
      processEntities: false,
      trimValues: false,
      cdataPropName: '#cdata',
      commentPropName: '#comment',
    };
    return new XMLBuilder({ ...opts, format: true }).build(new XMLParser(opts).parse(s));
  }
  if (min && op === 'js')
    return (
      (await (await import('terser')).minify(s, { compress: false, mangle: false })).code ?? ''
    );
  if (min && op === 'css') return (await import('csso')).minify(s).css;
  const plugins =
    op === 'js'
      ? [await import('prettier/plugins/babel'), await import('prettier/plugins/estree')]
      : op === 'html'
        ? [await import('prettier/plugins/html')]
        : [await import('prettier/plugins/postcss')];
  return (await import('prettier/standalone')).format(s, {
    parser: op === 'js' ? 'babel' : op,
    plugins,
  });
}
function regex(s: string, x: string) {
  const url = URL.createObjectURL(
    new Blob(
      [
        "onmessage=({data:[s,x]})=>{try{const a=[];for(const m of s.matchAll(new RegExp(x,'gu'))){a.push([m.index,m[0]]);if(a.length>=1000)break}postMessage(a)}catch{postMessage(null)}}",
      ],
      { type: 'text/javascript' },
    ),
  );
  const worker = new Worker(url);
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(reject, 1500);
    worker.onmessage = (e) => {
      clearTimeout(timer);
      if (e.data) resolve(print(e.data));
      else reject();
    };
    worker.onerror = () => reject();
    worker.postMessage([s, x]);
  }).finally(() => {
    worker.terminate();
    URL.revokeObjectURL(url);
  });
}
async function curl(s: string, net: boolean) {
  const args = parseShell(s.replace(/\\\r?\n/g, ' '));
  if (args.shift() !== 'curl' || args.some((a) => typeof a !== 'string')) throw Error();
  let url = '',
    method = '',
    body = '';
  const headers: [string, string][] = [];
  while (args.length) {
    const a = String(args.shift());
    if (a.startsWith('http')) url = new URL(a).href;
    else if (!args.length) throw Error();
    else if (['-X', '--request'].includes(a)) method = String(args.shift());
    else if (['-H', '--header'].includes(a)) {
      const h = String(args.shift()),
        i = h.indexOf(':');
      if (i < 1) throw Error();
      headers.push([h.slice(0, i), h.slice(i + 1).trim()]);
    } else if (['-d', '--data', '--data-raw'].includes(a)) body = String(args.shift());
    else throw Error();
  }
  if (!url) throw Error();
  method ||= body ? 'POST' : 'GET';
  const q = JSON.stringify;
  return net
    ? 'using var client = new HttpClient();\nusing var request = new HttpRequestMessage(new HttpMethod(' +
        q(method) +
        '), ' +
        q(url) +
        ');\n' +
        (body ? 'request.Content = new StringContent(' + q(body) + ');\n' : '') +
        headers
          .map(([k, v]) =>
            /^content-type$/i.test(k) && body
              ? 'request.Content.Headers.ContentType = System.Net.Http.Headers.MediaTypeHeaderValue.Parse(' +
                q(v) +
                ');'
              : 'request.Headers.TryAddWithoutValidation(' + q(k) + ', ' + q(v) + ');',
          )
          .join('\n') +
        '\nusing var response = await client.SendAsync(request);'
    : 'await fetch(' + q(url) + ', ' + print({ method, headers, body: body || undefined }) + ');';
}
export async function run(op: string, s: string, x: string, y: string) {
  const lines = s.split(/\r?\n/),
    unique = [...new Set(lines)],
    other = new Set(x.split(/\r?\n/));
  switch (op) {
    case 'regex':
      return regex(s, x);
    case 'fetch':
    case 'net':
      return curl(s, op === 'net');
    case 'jsx':
      if (!/^\s*<svg\b/i.test(s) || /<script|\bon\w+=|javascript:|[{}]/i.test(s)) throw Error();
      return s
        .replace(/\bclass=/g, 'className=')
        .replace(/xlink:href=/g, 'xlinkHref=')
        .replace(
          /\b(stroke|fill|clip|font|text)-([\w-]+)=/g,
          (_, a, b) => casing(a + '-' + b, 'camel') + '=',
        );
    case 'clean':
      return unique.join('\n');
    case 'trim':
      return lines
        .map((l) => l.trim())
        .filter(Boolean)
        .join('\n');
    case 'reverse':
      return lines.reverse().join('\n');
    case 'sort':
      return lines.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join('\n');
    case 'number':
      return lines.map((l, i) => i + 1 + '. ' + l).join('\n');
    case 'wrap':
      return lines.map((l) => x + l + y).join('\n');
    case 'replace':
      if (!x || (s.length / x.length) * y.length > 5000000) throw Error();
      return s.replaceAll(x, () => y);
    case 'quotes':
      return lines.map((l) => JSON.stringify(l)).join(', ');
    case 'array':
      return print(lines);
    case 'count':
      return [
        [...s].length,
        s.trim() ? s.trim().split(/\s+/).length : 0,
        s ? lines.length : 0,
      ].join(' / ');
    case 'lists':
    case 'intersect':
      return unique.filter((l) => other.has(l) === (op === 'intersect')).join('\n');
    case 'in':
    case 'numbers':
      return (
        '(' +
        unique
          .filter(Boolean)
          .sort()
          .map((l) => {
            if (op === 'in') return "'" + l.replaceAll("'", "''") + "'";
            if (!/^-?\d+(\.\d+)?$/.test(l)) throw Error();
            return l;
          })
          .join(', ') +
        ')'
      );
    case 'params':
      return unique.map((l) => '@' + casing(l, 'camel')).join(', ');
    case 'columns':
    case 'camel':
    case 'pascal':
    case 'title':
    case 'snake':
    case 'kebab':
    case 'constant':
      return lines.map((l) => casing(l, op)).join('\n');
    case 'url':
      return encodeURIComponent(s);
    case 'unurl':
      return decodeURIComponent(s);
    case 'query': {
      const u = new URL(s);
      return print({
        origin: u.origin,
        path: u.pathname,
        hash: u.hash,
        query: [...u.searchParams],
      });
    }
    case 'entities':
      return s
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
    case 'decode': {
      const el = document.createElement('textarea');
      el.innerHTML = s.replaceAll('<', '&lt;');
      return el.value;
    }
    case 'escape':
      return JSON.stringify(s);
    case 'unescape': {
      const v = JSON.parse(s);
      if (typeof v !== 'string') throw Error();
      return v;
    }
    case 'unicode':
    case 'invisible':
      return [...s]
        .map((c) =>
          op === 'invisible' && !/[\s\p{Cf}\p{Cc}]/u.test(c)
            ? c
            : '[U+' + c.codePointAt(0)?.toString(16).toUpperCase().padStart(4, '0') + ']',
        )
        .join('');
    case 'jwt': {
      const a = s.trim().split('.');
      if (a.length !== 3) throw Error();
      return print(
        a.slice(0, 2).map((t) =>
          JSON.parse(
            base64(
              t
                .replaceAll('-', '+')
                .replaceAll('_', '/')
                .padEnd(Math.ceil(t.length / 4) * 4, '='),
              true,
            ),
          ),
        ),
      );
    }
    case 'unix':
      if (!/^-?\d{1,13}$/.test(s.trim())) throw Error();
      return new Date(Number(s) * (Math.abs(+s) < 1e11 ? 1000 : 1)).toISOString();
    case 'iso': {
      const ms = Date.parse(s);
      if (!Number.isFinite(ms)) throw Error();
      return Math.floor(ms / 1000) + ' s\n' + ms + ' ms';
    }
    case 'cron':
      return new (await import('croner')).Cron(s, { paused: true })
        .nextRuns(10)
        .map((d) => d.toLocaleString())
        .join('\n');
    case 'schedule':
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw Error();
      return +s.slice(3) + ' ' + +s.slice(0, 2) + ' * * *';
    case 'base': {
      if (!s.trim()) throw Error();
      const n = BigInt(s);
      return [2, 8, 10, 16].map((b) => b + ' → ' + n.toString(b)).join('\n');
    }
    default:
      return convert(op, s, x, y);
  }
}
