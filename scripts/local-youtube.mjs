import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, realpath, writeFile, rename } from 'node:fs/promises';
import { request } from 'node:https';
import { basename, dirname, extname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { content, readPlan } from '../src/app/features/tools/creator/plan.ts';
import { metadata } from '../src/app/features/tools/creator/manager/youtube-data.ts';

const origin = 'https://localhost:7282';
const root = fileURLToPath(new URL('../.ambiente/', import.meta.url));
const privateDirectory = resolve(root, 'youtube-cli');
const credentialPath = resolve(privateDirectory, 'client.json');
const certificate = resolve(root, 'https/localhost.crt');
const chunkSize = 8 * 1024 * 1024;
const headers = { 'X-SchizoSync': '1' };
const files = {
  video: {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
  },
  capa: { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' },
  srt: { '.srt': 'application/octet-stream' },
};

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function saveJson(path, value, exclusive = false) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const target = exclusive ? path : path + '.' + randomUUID();
  await writeFile(target, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
  if (!exclusive) await rename(target, path);
}

async function api(path, token, { method = 'GET', body, extra = {} } = {}) {
  const ca = await readFile(certificate);
  return new Promise((done, fail) => {
    const outgoing = request(
      origin + '/local-publish' + path,
      {
        ca,
        method,
        headers: {
          ...headers,
          Authorization: 'Bearer ' + token,
          ...(body ? { 'Content-Length': body.length } : {}),
          ...extra,
        },
      },
      (incoming) => {
        const parts = [];
        incoming.on('data', (part) => parts.push(part));
        incoming.on('error', fail);
        incoming.on('end', () => {
          const raw = Buffer.concat(parts).toString('utf8');
          try {
            const data =
              raw && incoming.headers['content-type']?.includes('application/json')
                ? JSON.parse(raw)
                : null;
            done({ code: incoming.statusCode, data, range: incoming.headers.range });
          } catch (error) {
            fail(error);
          }
        });
      },
    );
    outgoing.setTimeout(60000, () =>
      outgoing.destroy(Error('O SchizoSync não respondeu a tempo.')),
    );
    outgoing.on('error', fail);
    outgoing.end(body);
  });
}

function json(value) {
  return {
    body: Buffer.from(JSON.stringify(value)),
    extra: { 'Content-Type': 'application/json' },
  };
}

function success(result, action) {
  if (result.code >= 200 && result.code < 300) return result.data;
  if (result.code === 401)
    throw Error('Autorização indisponível. Confira a autorização local e a do canal.');
  if (result.data?.code === 'destination_unavailable')
    throw Error('Confira se o perfil e o destino YouTube do YAML estão ativos no SchizoSync.');
  throw Error(action + ' (HTTP ' + result.code + ').');
}

async function authorize() {
  let credential = await readJson(credentialPath);
  if (credential) {
    const current = await api('/connection', credential.token);
    if (current.code === 200) {
      console.log('Este computador já está autorizado para ' + current.data.title + '.');
      console.log(
        'Para trocar o canal, revogue o vínculo em ' +
          origin +
          '/local-publish/authorize e rode autorizar novamente.',
      );
      return;
    }
    if (current.code !== 401) success(current, 'Falha ao verificar o vínculo local');
  }
  credential = { token: randomBytes(32).toString('base64url') };
  const response = await api('/pair', credential.token, { method: 'POST' });
  const pairing = success(response, 'Falha ao iniciar a autorização');
  await saveJson(credentialPath, credential);
  console.log(
    'Abra este endereço no navegador em que você já usa o SchizoSync. O link vence em 10 minutos.',
  );
  console.log(origin + pairing.url);
}

async function inputMedia(folder, kind, value) {
  const path = await realpath(resolve(folder, value));
  const type = files[kind][extname(path).toLowerCase()];
  if (!type) throw Error('Formato inválido no arquivo ' + kind + '.');
  const file = await open(path, 'r');
  try {
    const info = await file.stat();
    const limit = kind === 'capa' ? 2097152 : kind === 'srt' ? 104857600 : Infinity;
    if (!info.isFile() || info.size <= 0 || info.size > limit)
      throw Error('Tamanho inválido no arquivo ' + kind + '.');
    const digest = createHash('sha256');
    for await (const part of file.createReadStream({ autoClose: false })) digest.update(part);
    await verifyFile(file, { size: info.size, mtime: info.mtimeMs, ino: info.ino, dev: info.dev });
    return {
      path,
      type,
      size: info.size,
      hash: digest.digest('hex'),
      mtime: info.mtimeMs,
      ino: info.ino,
      dev: info.dev,
    };
  } finally {
    await file.close();
  }
}

async function prepare(path) {
  const yaml = await realpath(path);
  const plan = readPlan(await readFile(yaml, 'utf8'));
  if (
    Object.keys(plan.redes).length !== 1 ||
    !plan.redes.YouTube ||
    !plan.arquivos?.video ||
    !plan.redes.YouTube.destino
  )
    throw Error('Informe um destino exclusivo do YouTube e o caminho do vídeo no YAML.');
  const fields = content(plan, 'YouTube');
  if (!fields.date) throw Error('Informe no YAML a data e o horário da publicação pública.');
  // Let an already-started transfer be checked after its scheduled time. New jobs check time again.
  const kids = plan.redes.YouTube.feitoParaCriancas === 'sim' ? 'yes' : 'no';
  const meta = metadata(fields.title, fields.caption, 'schedule', kids, fields.date, 0);
  const media = {};
  for (const [kind, value] of Object.entries(plan.arquivos))
    media[kind] = await inputMedia(dirname(yaml), kind, value);
  const { descricao = plan.descricao, hashtags = plan.hashtags } = plan.redes.YouTube;
  return {
    yaml,
    destination: plan.redes.YouTube.destino,
    profile: plan.perfil,
    description: descricao,
    hashtags,
    date: fields.date,
    meta,
    media,
  };
}

function show(prepared, channel) {
  console.log('Canal: ' + (channel?.title ?? prepared.destination));
  console.log('Título: ' + prepared.meta.snippet.title);
  const date = new Date(prepared.meta.status.publishAt);
  console.log('Publicação pública: ' + date.toLocaleString('pt-BR', { timeZoneName: 'short' }));
  console.log(
    'Feito para crianças: ' + (prepared.meta.status.selfDeclaredMadeForKids ? 'Sim' : 'Não'),
  );
  console.log(
    'Arquivos: ' +
      Object.values(prepared.media)
        .map((file) => basename(file.path))
        .join(', '),
  );
}

function channelName(value) {
  return value
    .normalize('NFD')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
}

function jobPath(yaml, channelId) {
  const id = createHash('sha256')
    .update(channelId + '\0' + yaml)
    .digest('hex');
  return resolve(privateDirectory, 'jobs', id + '.json');
}

async function jobFor(prepared, channel, create = true) {
  const path = jobPath(prepared.yaml, channel.id);
  const signature = createHash('sha256')
    .update(JSON.stringify([prepared.meta, Object.values(prepared.media).map((f) => f.hash)]))
    .digest('hex');
  let current = await readJson(path);
  if (!current && !create) throw Error('Nenhuma tentativa encontrada para este YAML.');
  if (!current) {
    const initial = { post: randomUUID(), signature, attachments: {} };
    try {
      await saveJson(path, initial, true);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    current = await readJson(path);
  }
  if (current.signature !== signature) {
    throw Error(
      'Já existe uma tentativa para este YAML com outros dados. Confira o Studio antes de criar outra publicação.',
    );
  }
  return { path, current };
}

async function verifyFile(file, expected) {
  const stat = await file.stat();
  if (
    !stat.isFile() ||
    stat.size !== expected.size ||
    stat.mtimeMs !== expected.mtime ||
    stat.dev !== expected.dev ||
    stat.ino !== expected.ino
  )
    throw Error('O arquivo mudou depois da verificação. Por segurança, o envio foi interrompido.');
}

async function upload(send, prepared, channel, status) {
  const video = prepared.media.video;
  const deadline = Date.parse(prepared.meta.status.publishAt);
  if (deadline <= Date.now()) {
    throw Error('O horário autorizado já passou. Nenhum envio será iniciado ou retomado.');
  }
  let transfer,
    offset = 0;
  if (status) {
    if (
      status.state !== 'incomplete' ||
      status.total !== video.size ||
      !Number.isInteger(status.received) ||
      status.received < 0 ||
      status.received >= video.size ||
      !status.transfer
    )
      throw Error('O envio anterior está sem confirmação. Confira o Studio antes de criar outro.');
    transfer = status.transfer;
    offset = status.received;
  } else {
    if (deadline <= Date.now() + 60000)
      throw Error('O horário precisa estar mais de um minuto no futuro. Nenhum vídeo foi enviado.');
    const options = json({ ...prepared.meta, workspaceReceipt: receiptFor(prepared, channel) });
    const init = await send('start', {
      method: 'POST',
      body: options.body,
      extra: {
        ...options.extra,
        'X-Upload-Content-Type': video.type,
        'X-Upload-Content-Length': video.size,
      },
    });
    transfer = success(init, 'Não foi possível iniciar o envio').transfer;
  }
  const file = await open(video.path, 'r');
  try {
    while (offset < video.size) {
      if (deadline <= Date.now()) throw Error('O horário autorizado passou antes do fim do envio.');
      await verifyFile(file, video);
      const block = Buffer.alloc(Math.min(chunkSize, video.size - offset));
      const { bytesRead } = await file.read(block, 0, block.length, offset);
      if (bytesRead !== block.length) throw Error('Não foi possível ler o vídeo.');
      const result = await send(transfer, {
        method: 'PUT',
        body: block,
        extra: {
          'Content-Type': video.type,
          'Content-Range': 'bytes ' + offset + '-' + (offset + bytesRead - 1) + '/' + video.size,
        },
      });
      if (result.code !== 308) return success(result, 'O envio não foi confirmado');
      const received = Number(/^bytes=0-(\d+)$/.exec(result.range ?? '')?.[1]) + 1;
      if (!Number.isInteger(received) || received <= offset || received >= video.size)
        throw Error('Retomada sem confirmação. Rode o mesmo comando para consultar a tentativa.');
      offset = received;
    }
  } finally {
    await file.close();
  }
  throw Error('O envio ficou sem confirmação. Rode o mesmo comando para verificar.');
}

async function finishAttachments(send, prepared, job, id) {
  for (const [kind, action] of [
    ['capa', 'cover'],
    ['srt', 'caption'],
  ]) {
    const media = prepared.media[kind];
    if (!media || job.current.attachments[kind] === 'sent') continue;
    if (job.current.attachments[kind] === 'pending') {
      throw Error('O resultado do anexo ' + kind + ' ficou incerto. Confira o anexo no Studio.');
    }
    const file = await open(media.path, 'r');
    try {
      await verifyFile(file, media);
      const body = await file.readFile();
      job.current.attachments[kind] = 'pending';
      await saveJson(job.path, job.current);
      const url =
        action + '?videoId=' + encodeURIComponent(id) + (kind === 'srt' ? '&language=pt-BR' : '');
      const result = await send(url, {
        method: 'POST',
        body,
        extra: { 'Content-Type': media.type },
      });
      if (result.code < 500 && (result.code < 200 || result.code >= 300)) {
        delete job.current.attachments[kind];
        await saveJson(job.path, job.current);
      }
      success(result, 'Não foi possível anexar ' + kind);
      job.current.attachments[kind] = 'sent';
      await saveJson(job.path, job.current);
      console.log(
        kind === 'srt' ? 'Legenda recebida pelo YouTube.' : 'Capa recebida pelo YouTube.',
      );
    } finally {
      await file.close();
    }
  }
}

async function localConnection() {
  const credential = await readJson(credentialPath);
  if (!credential) throw Error('Execute publicar-youtube autorizar uma vez antes de agendar.');
  const channel = success(await api('/connection', credential.token), 'Falha ao conferir o canal');
  return { channel, credential };
}

async function publishingContext(prepared, create) {
  const { channel, credential } = await localConnection();
  const destination = channelName(prepared.destination);
  if (
    prepared.destination !== channel.id &&
    (!destination || destination !== channelName(channel.title))
  )
    throw Error(
      'O destino do YAML não corresponde ao canal autorizado. Use o ID exato do canal no YAML.',
    );
  const job = await jobFor(prepared, channel, create);
  const send = (path, options) =>
    api(
      '/channels/' + encodeURIComponent(channel.id) + '/publish/' + job.current.post + '/' + path,
      credential.token,
      options,
    );
  return { channel, job, send };
}

function receiptFor(prepared, channel) {
  return {
    profile: prepared.profile || channel.title,
    target: prepared.destination,
    title: prepared.meta.snippet.title,
    description: prepared.description,
    hashtags: prepared.hashtags,
    date: prepared.date,
    publishAt: prepared.meta.status.publishAt,
    kids: prepared.meta.status.selfDeclaredMadeForKids,
    video: prepared.media.video.path,
    cover: prepared.media.capa?.path,
    srt: prepared.media.srt?.path,
  };
}

async function recordReceipt(prepared, channel, send) {
  const result = await send('receipt', { method: 'POST', ...json(receiptFor(prepared, channel)) });
  success(
    result,
    'Não foi possível registrar em Publicações' +
      (result.data?.code ? ' · ' + result.data.code : ''),
  );
  console.log('Registro salvo em Publicações e Histórico.');
}

async function schedule(prepared) {
  const { channel, job, send } = await publishingContext(prepared, true);
  show(prepared, channel);
  const check = () => send('status', { method: 'POST', ...json({}) });
  const checked = await check();
  const existing =
    checked.code === 404 ? null : success(checked, 'Não foi possível conferir a tentativa');
  const result =
    existing?.state === 'confirmed'
      ? existing.video
      : await upload(send, prepared, channel, existing);
  const url = 'https://studio.youtube.com/video/' + result.id + '/edit';
  console.log('Vídeo recebido: ' + url);
  let video;
  for (let attempt = 0; attempt < 8; attempt++) {
    const confirmation = success(await check(), 'Não foi possível confirmar no YouTube');
    if (confirmation.state !== 'confirmed')
      throw Error('O YouTube ainda não confirmou o vídeo. ' + url);
    video = confirmation.video;
    const publishAt = video.publishAt ?? result.status?.publishAt;
    if (Date.parse(publishAt) !== Date.parse(prepared.meta.status.publishAt))
      throw Error('O YouTube não confirmou o horário solicitado. Confira no Studio. ' + url);
    if (attempt === 0) {
      console.log('Agendamento confirmado pelo YouTube: ' + publishAt);
      try {
        await recordReceipt(prepared, channel, send);
      } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
      }
    }
    if (video.processing === 'processed' || !(prepared.media.capa || prepared.media.srt)) break;
    if (video.processing && video.processing !== 'uploaded')
      throw Error('O YouTube informou o estado ' + video.processing + '. Confira no Studio.');
    if (attempt < 7) await delay(5000);
  }
  if (video.processing !== 'processed' && (prepared.media.capa || prepared.media.srt)) {
    throw Error(
      'O vídeo está agendado. Ainda está processando. Rode o mesmo comando para concluir os anexos.',
    );
  }
  await finishAttachments(send, prepared, job, result.id);
}

async function report(path) {
  const { channel, credential } = await localConnection();
  const job = await readJson(jobPath(await realpath(path), channel.id));
  if (!job) throw Error('Nenhuma tentativa encontrada para este YAML.');
  const result = await api(
    '/channels/' + encodeURIComponent(channel.id) + '/publish/' + job.post + '/report',
    credential.token,
  );
  const data = success(result, 'Não foi possível consultar a publicação');
  if (!data?.video) throw Error('O YouTube ainda não confirmou esta publicação.');
  console.log(JSON.stringify({ channel: channel.title, ...data }, null, 2));
}

try {
  const [mode, path, confirmation] = process.argv.slice(2);
  if (mode === 'autorizar' && !path) await authorize();
  else if (mode === 'validar' && path && !confirmation) show(await prepare(path));
  else if (mode === 'agendar' && path && confirmation === '--confirmar')
    await schedule(await prepare(path));
  else if (mode === 'registrar' && path && !confirmation) {
    const prepared = await prepare(path);
    const { channel, send } = await publishingContext(prepared, false);
    await recordReceipt(prepared, channel, send);
  } else if (mode === 'conferir' && path && !confirmation) await report(path);
  else
    throw Error(
      'Use publicar-youtube autorizar | validar <YAML> | agendar <YAML> --confirmar | registrar <YAML> | conferir <YAML>.',
    );
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Falha no envio.');
  process.exitCode = 1;
}
