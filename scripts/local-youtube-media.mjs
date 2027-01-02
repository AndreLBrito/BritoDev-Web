import { randomUUID } from 'node:crypto';

const googleUpload = 'https://www.googleapis.com/upload/youtube/v3/';
const chunkSize = 8 * 1024 * 1024;

async function toGoogle(url, accessToken, method, headers, body) {
  const endpoint = new URL(url);
  if (
    endpoint.origin !== 'https://www.googleapis.com' ||
    !endpoint.pathname.startsWith('/upload/') ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash ||
    typeof accessToken !== 'string' ||
    !accessToken
  )
    throw Error('Credencial ou destino inválido para envio direto.');
  try {
    const response = await fetch(endpoint, {
      method,
      redirect: 'manual',
      cache: 'no-store',
      credentials: 'omit',
      headers: { ...headers, Authorization: 'Bearer ' + accessToken },
      body,
      signal: AbortSignal.timeout(120000),
    });
    // A resumable 308 has no redirect target.
    if (response.status === 308 && response.headers.has('location'))
      throw Error('Destino de envio alterado.');
    const data = response.headers.get('content-type')?.includes('application/json')
      ? await response.json()
      : null;
    return { code: response.status, range: response.headers.get('range'), data };
  } catch {
    throw Error('O YouTube não confirmou a transferência. Rode o mesmo comando para conferir.');
  }
}

export async function uploadLocalVideo(
  file,
  video,
  { uri, accessToken },
  offset,
  deadline,
  verify,
) {
  while (offset < video.size) {
    if (deadline <= Date.now()) throw Error('O horário autorizado passou antes do fim do envio.');
    await verify(file, video);
    const block = Buffer.alloc(Math.min(chunkSize, video.size - offset));
    const { bytesRead } = await file.read(block, 0, block.length, offset);
    if (bytesRead !== block.length) throw Error('Não foi possível ler o vídeo.');
    await verify(file, video);
    const end = offset + bytesRead - 1;
    const result = await toGoogle(
      uri,
      accessToken,
      'PUT',
      {
        'Content-Type': video.type,
        'Content-Range': 'bytes ' + offset + '-' + end + '/' + video.size,
      },
      block,
    );
    if (result.code !== 308) {
      if (result.code >= 200 && result.code < 300 && end + 1 !== video.size)
        throw Error('A resposta de envio ficou incerta. Rode o mesmo comando para conferir.');
      return result;
    }
    const match = /^bytes=0-(\d+)$/.exec(result.range ?? '');
    const received = match && Number(match[1]) + 1;
    if (
      !Number.isSafeInteger(received) ||
      received <= offset ||
      received > end + 1 ||
      received >= video.size
    )
      throw Error('Retomada sem confirmação. Rode o mesmo comando para conferir a tentativa.');
    offset = received;
  }
  throw Error('O envio ficou sem confirmação. Rode o mesmo comando para verificar.');
}

export function uploadLocalAttachment(kind, video, type, data, accessToken) {
  if (kind === 'cover') {
    const url =
      googleUpload +
      'thumbnails/set?' +
      new URLSearchParams({ videoId: video, uploadType: 'media' });
    return toGoogle(url, accessToken, 'POST', { 'Content-Type': type }, data);
  }
  if (kind !== 'caption') throw Error('Tipo de anexo inválido.');
  const boundary = randomUUID();
  const snippet = JSON.stringify({
    snippet: { videoId: video, language: 'pt-BR', name: 'pt-BR', isDraft: false },
  });
  const body = Buffer.concat([
    Buffer.from(
      '--' +
        boundary +
        '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
        snippet +
        '\r\n--' +
        boundary +
        '\r\nContent-Type: application/octet-stream\r\n\r\n',
    ),
    data,
    Buffer.from('\r\n--' + boundary + '--\r\n'),
  ]);
  return toGoogle(
    googleUpload + 'captions?part=snippet&uploadType=multipart',
    accessToken,
    'POST',
    { 'Content-Type': 'multipart/related; boundary=' + boundary },
    body,
  );
}
