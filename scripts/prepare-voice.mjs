import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
const directory = '.angular/voice';
const output = directory + '/assets';
import models from '../src/app/features/tools/teleprompter/models.json' with { type: 'json' };
const hashes = {
  'pt-0.3': '6e1ce909032e1afa7a88e68a3d628ecafff302bdf195befab308826c395e93b7',
  'en-us-0.15': '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498',
  'es-0.42': '09b239888f633ef2f0b4e09736e3d9936acfd810bc65d53fad45261762c6511f',
};
await mkdir(output, { recursive: true });
// Vosk Browser 0.0.8 bundles the worker as base64. Serve it separately so the
// reader can cancel initialization and stream split assets without a service worker.
const source = await readFile(createRequire(import.meta.url).resolve('vosk-browser'), 'utf8');
const encoded = source.split("'").find((part) => part.length > 100000);
if (!encoded) throw Error('Worker do Vosk ausente');
const worker = Buffer.from(encoded, 'base64');
if (!worker.includes('new RecognizerWorker()')) throw Error('Versão incompatível do Vosk');
// Each language needs an isolated IndexedDB mount for independent removal.
const mount = 'const storagePath = "/vosk";';
if (!worker.includes(mount)) throw Error('Montagem Vosk incompatível');
await writeFile(
  output + '/engine.js',
  worker.toString().replace(mount, 'const storagePath = self.voiceStore;'),
);
for (const model of Object.values(models)) await prepare(model);
async function prepare(model) {
  const name = 'vosk-model-small-' + model;
  const digest = hashes[model];
  const lang = model.split('-')[0];
  const manifest = output + '/' + model + '.json';
  const cached = await readFile(manifest, 'utf8').catch(() => null);
  if (cached) {
    const parts = JSON.parse(cached);
    const valid = await Promise.all(
      parts.map(
        async (p) => (await stat(output + '/' + p.file).catch(() => null))?.size === p.size,
      ),
    );
    if (valid.length && valid.every(Boolean)) return;
  }
  const zip = directory + '/' + lang + '.zip';
  let bytes = await readFile(zip).catch(() => null);
  const hash = (data) => createHash('sha256').update(data).digest('hex');
  if (!bytes || hash(bytes) !== digest) {
    const response = await fetch('https://alphacephei.com/vosk/models/' + name + '.zip');
    if (!response.ok) throw Error('Download do modelo falhou: ' + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
    if (hash(bytes) !== digest) throw Error('Arquivo do modelo inválido');
    await writeFile(zip, bytes);
  }
  if (process.platform === 'win32') execFileSync('tar', ['-xf', lang + '.zip'], { cwd: directory });
  else execFileSync('unzip', ['-oq', lang + '.zip'], { cwd: directory });
  execFileSync('tar', ['-czf', lang + '.tar.gz', name], { cwd: directory });
  const archive = await readFile(directory + '/' + lang + '.tar.gz');
  const parts = [];
  const limit = 8 * 1024 * 1024;
  for (let offset = 0; offset < archive.length; offset += limit) {
    const part = archive.subarray(offset, offset + limit);
    const file = lang + '-' + hash(part).slice(0, 16) + '.bin';
    await writeFile(output + '/' + file, part);
    parts.push({ file, size: part.length });
  }
  await writeFile(manifest, JSON.stringify(parts));
}
