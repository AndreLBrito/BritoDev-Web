import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { empty, prepareProfile } from '../src/app/features/tools/creator/manager/workspace.ts';

let host = '127.0.0.1:4284';
const origin = process.env.SOCIAL_ORIGIN ?? 'http://127.0.0.1:4282';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin))
  throw Error('Origem inválida');
const path = join(homedir(), '.britodev-social-session');
const file = process.argv[2];
if (file) {
  const payload = readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, '');
  if (Buffer.byteLength(payload) > 65536) throw Error('Limite de 64 KiB');
  prepareProfile(empty(), JSON.parse(payload));
  const response = await fetch('http://' + host + '/v1/profile', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + readFileSync(path, 'utf8') },
    body: payload,
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
  });
  console.log(await response.text());
  if (!response.ok) process.exitCode = 1;
} else {
  const token = randomBytes(32).toString('hex');
  const pair = randomBytes(8).toString('hex');
  const session = randomBytes(32).toString('hex');
  let waiting,
    job,
    paired = false;
  function finish(status, message) {
    if (!job) return;
    clearTimeout(job.timer);
    job.res.writeHead(status).end(message);
    job = undefined;
  }
  const server = createServer(async (req, res) => {
    const end = (s, body = '') => res.writeHead(s).end(body);
    res.setHeader('Cache-Control', 'no-store');
    if (req.headers.host !== host) return end(403);
    if (req.url === '/v1/profile') {
      if (
        req.method !== 'POST' ||
        req.headers.origin ||
        req.headers.authorization !== 'Bearer ' + token
      )
        return end(403);
      let raw = '';
      try {
        req.setEncoding('utf8');
        for await (const part of req) {
          raw += part;
          if (Buffer.byteLength(raw) > 65536) return end(413);
        }
        prepareProfile(empty(), JSON.parse(raw));
      } catch {
        return end(400, 'Perfil inválido');
      }
      if (job || !waiting || waiting.destroyed)
        return end(409, 'Sem aba autorizada disponível ou envio em andamento.');
      const id = randomUUID();
      job = {
        id,
        res,
        timer: setTimeout(() => finish(504, 'Sem confirmação. Confira antes de reenviar.'), 35000),
      };
      waiting.end(JSON.stringify({ id, data: JSON.parse(raw) }));
      waiting = undefined;
      return;
    }
    if (req.headers.origin !== origin) return end(403);
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'POST');
    if (req.method === 'OPTIONS') return end(204);
    if (req.method !== 'POST') return end(405);
    if (req.url === '/pair' && !paired && req.headers.authorization === 'Bearer ' + pair) {
      paired = true;
      return end(200, session);
    }
    if (!paired || req.headers.authorization !== 'Bearer ' + session) return end(403);
    if (req.url === '/next' && !waiting && !job) {
      waiting = res;
      const timer = setTimeout(() => end(204), 20000);
      res.on('close', () => {
        clearTimeout(timer);
        if (waiting === res) waiting = undefined;
      });
      return;
    }
    if (req.url === '/stop') {
      paired = false;
      waiting?.end();
      waiting = undefined;
      finish(409, 'Sessão encerrada sem confirmação.');
      end(204);
      server.close();
      return;
    }
    if (job && req.url === '/saved/' + job.id) {
      finish(200, 'Perfil salvo no navegador.');
      return end(204);
    }
    if (job && req.url === '/failed/' + job.id) {
      finish(409, 'Falha na validação ou gravação. Confira o Social Manager.');
      return end(204);
    }
    end(409);
  });
  server.listen(process.env.SOCIAL_TEST_PORT === '0' ? 0 : 4284, '127.0.0.1', () => {
    host = '127.0.0.1:' + server.address().port;
    writeFileSync(path, token, { mode: 0o600 });
    process.on('exit', () => {
      try {
        if (readFileSync(path, 'utf8') === token) unlinkSync(path);
      } catch {
        /* already removed */
      }
    });
    console.log(origin + ' · IA local · ' + host + ' · ' + pair);
    setTimeout(() => {
      if (!paired) server.close();
    }, 300000).unref();
    setTimeout(() => {
      paired = false;
      waiting?.writeHead(403).end();
      server.close();
    }, 3600000).unref();
  });
}
