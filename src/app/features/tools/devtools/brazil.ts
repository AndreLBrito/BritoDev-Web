import { generate, check } from './transform';
import { PIS } from 'validation-br/pis-pasep';
import { CNH } from 'validation-br/cnh';
import { TituloEleitor } from 'validation-br/tituloEleitor';
import { Renavam } from 'validation-br/renavam';
import { CarPlate } from 'validation-br/carplate';
import { isPhone } from 'validation-br';
export const states =
  'RO AC AM RR PA AP TO MA PI CE RN PB PE AL SE BA MG ES RJ SP PR SC RS MS MT GO DF'.split(' ');
const codes =
  '11 12 13 14 15 16 17 21 22 23 24 25 26 27 28 29 31 32 33 35 41 42 43 50 51 52 53'.split(' ');
const num = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
const docs = { pis: PIS, cnh: CNH, titleid: TituloEleitor, renavam: Renavam, plate: CarPlate };
export function digit(s: string, ean = false) {
  const sum = [...s]
    .reverse()
    .reduce((a, c, i) => a + Number(c) * (ean ? 3 - (i % 2) * 2 : 2 + (i % 8)), 0);
  return (ean ? (10 - (sum % 10)) % 10 : ((11 - (sum % 11)) % 11) % 10).toString();
}
export function key(op: string, uf: string) {
  const s =
    codes[states.indexOf(uf)] +
    new Date().toISOString().slice(2, 7).replace('-', '') +
    generate(false, false, false) +
    op +
    '001' +
    num(9) +
    '1' +
    num(8);
  return s + digit(s);
}
export function readKey(raw: string) {
  const s = raw.replace(/\s/g, '');
  if (
    !/^\d{44}$/.test(s) ||
    digit(s.slice(0, -1)) !== s[43] ||
    !states[codes.indexOf(s.slice(0, 2))] ||
    !/^0[1-9]$|^1[012]$/.test(s.slice(4, 6)) ||
    !['55', '65', '57', '58'].includes(s.slice(20, 22))
  )
    throw Error();
  return {
    UF: states[codes.indexOf(s.slice(0, 2))],
    AAMM: s.slice(2, 6),
    CNPJ: check('cnpj', s.slice(6, 20), true),
    modelo: s.slice(20, 22),
    serie: s.slice(22, 25),
    numero: s.slice(25, 34),
    tpEmis: s[34],
    codigo: s.slice(35, 43),
    DV: s[43],
  };
}
export function sample(op: string, ddd: string) {
  if (op === 'phone') {
    if (!/^\d{2}$/.test(ddd) || !isPhone(ddd + '987654321')) throw Error();
    return ddd + '9' + num(8);
  }
  if (op === 'legacy') return String(CarPlate.generate()).slice(0, 3) + '-' + num(4);
  if (op === 'gtin') {
    const s = num(12);
    return s + digit(s, true);
  }
  return String(docs[op as keyof typeof docs].generate());
}
export async function valid(op: string, s: string, uf: string) {
  if (!s.trim()) return false;
  if (op === 'ie') return (await import('./ie')).validateRegistration(s, uf);
  if (op === 'gtin')
    return /^(\d{8}|\d{12,14})$/.test(s) && digit(s.slice(0, -1), true) === s.at(-1);
  if (op === 'phone') return isPhone(s);
  if (op === 'legacy') return /^[a-z]{3}-?\d{4}$/i.test(s);
  if (op === 'plate') return /^[a-z]{3}\d[a-z]\d{2}$/i.test(s);
  return docs[op as keyof typeof docs].isValid(s);
}
export function mock(person: boolean, uf: string, i: number) {
  const id = num(6) + i;
  return {
    id: i,
    nome: person
      ? ['Ana', 'Paulo', 'Lia', 'João'][i % 4] + ' Teste ' + id
      : 'Empresa ' + id + ' Ltda',
    [person ? 'cpf' : 'cnpj']: generate(person, false, false),
    email: 'teste' + id + '@example.com',
    uf,
    endereco: 'Rua Exemplo, ' + i,
  };
}
async function get(url: string) {
  const res = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw Error('api');
  return res.json();
}
export async function lookup(op: string, raw: string, uf: string, city: string) {
  const s = raw.trim(),
    ibge = 'https://servicodados.ibge.gov.br/api/',
    br = 'https://brasilapi.com.br/api/',
    via = 'https://viacep.com.br/ws/';
  if (!states.includes(uf)) throw Error();
  if (op === 'cities')
    return (await get(ibge + 'v1/localidades/estados/' + uf + '/municipios')).map(
      ({ id, nome }: { id: number; nome: string }) => ({ id, nome }),
    );
  if (op === 'address') {
    if ([city.trim(), s].some((x) => x.length < 3 || x.length > 90 || !/\p{L}/u.test(x)))
      throw Error();
    return get(
      via + uf + '/' + encodeURIComponent(city.trim()) + '/' + encodeURIComponent(s) + '/json/',
    );
  }
  if (op === 'cep') {
    const cep = check('cep', s, false);
    const r = await get(via + cep + '/json/').catch(() => get(br + 'cep/v2/' + cep));
    if (r.erro) throw Error('api');
    return r;
  }
  const code = s.replace(/[./-]/g, '');
  if (!/^\d+$/.test(code) || code.length !== (op === 'ncm' ? 8 : 7)) throw Error();
  return get(op === 'ncm' ? br + 'ncm/v1/' + code : ibge + 'v2/cnae/subclasses/' + code);
}
