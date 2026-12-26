import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { empty, prepareProfile } from '../src/app/features/tools/creator/manager/workspace.ts';

const origin = process.env.SOCIAL_ORIGIN ?? 'http://127.0.0.1:4282';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin))
  throw Error('Origem local inválida');
const file = process.argv[2];
if (!file) throw Error('Use npm run social:send -- perfil.json (ou - para stdin)');
const payload = readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, '');
if (payload.length > 65536) throw Error('JSON muito grande');
prepareProfile(empty(), JSON.parse(payload));
const code = randomBytes(6).toString('hex');
const server = createServer((req, res) => {
  const end = (status) => {
    res.writeHead(status);
    res.end();
  };
  if (
    req.headers.host !== '127.0.0.1:4283' ||
    req.headers.origin !== origin ||
    req.url !== '/v1/profile'
  )
    return end(403);
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET');
    res.setHeader('Access-Control-Allow-Headers', 'X-Pairing-Code');
    return end(204);
  }
  if (req.method !== 'GET' || req.headers['x-pairing-code'] !== code || !server.listening)
    return end(403);
  server.close();
  res.setHeader('Content-Type', 'application/json');
  res.end(payload);
});
server.listen(4283, '127.0.0.1', () => {
  console.log(origin + '/pt-br/social-manager/ · IA local · ' + code + ' (5 min)');
  setTimeout(() => server.close(), 300000).unref();
});
