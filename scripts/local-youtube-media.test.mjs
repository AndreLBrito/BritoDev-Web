import assert from 'node:assert/strict';
import { test } from 'node:test';
import { uploadLocalAttachment, uploadLocalVideo } from './local-youtube-media.mjs';

const segment = 8 * 1024 * 1024;
const video = { size: segment + 1, type: 'video/mp4' };
const grant = { uri: 'https://www.googleapis.com/upload/session', accessToken: 'fixture' };
const file = {
  read: (buffer, offset, length, position) => {
    buffer.fill(position === 0 ? 0x61 : 0x62, offset, offset + length);
    return { bytesRead: length };
  },
};
const until = () => Date.now() + 60_000;
const verify = () => undefined;

test('vídeo segue direto para o Google e retoma no mesmo endereço após interrupção', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(options.headers['Content-Range']);
    assert.equal(url.href, grant.uri);
    assert.equal(options.headers.Authorization, 'Bearer fixture');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual');
    if (requests.length === 1) {
      assert.equal(options.body.length, segment);
      assert.equal(options.body[0], 0x61);
      return new Response(null, { status: 308, headers: { Range: 'bytes=0-8388607' } });
    }
    assert.equal(options.body.toString(), 'b');
    if (requests.length === 2) throw new TypeError('conexão interrompida');
    return Response.json({ id: 'LocalVid123' }, { status: 201 });
  });
  await assert.rejects(uploadLocalVideo(file, video, grant, 0, until(), verify), /mesmo comando/);
  const resumed = await uploadLocalVideo(file, video, grant, segment, until(), verify);
  assert.equal(resumed.data.id, 'LocalVid123');
  assert.deepEqual(requests, [
    'bytes 0-8388607/8388609',
    'bytes 8388608-8388608/8388609',
    'bytes 8388608-8388608/8388609',
  ]);
});

test('recusa destino externo, horário passado e deslocamento adiantado pelo servidor', async (t) => {
  const send = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 308, headers: { Range: 'bytes=0-8388608' } }),
  );
  await assert.rejects(
    uploadLocalVideo(
      file,
      video,
      { ...grant, uri: 'https://example.test/upload/session' },
      0,
      until(),
      verify,
    ),
    /destino inválido/,
  );
  await assert.rejects(
    uploadLocalVideo(file, video, grant, 0, Date.now() - 1, verify),
    /horário autorizado/,
  );
  assert.equal(send.mock.callCount(), 0);
  await assert.rejects(
    uploadLocalVideo(file, video, grant, 0, until(), verify),
    /Retomada sem confirmação/,
  );
  assert.equal(send.mock.callCount(), 1);
});

test('capa e SRT seguem para o Google com seus formatos e o vídeo já confirmado', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options]);
    return Response.json({ accepted: true });
  });
  const image = Buffer.from([1, 2, 3]);
  assert.equal(
    (await uploadLocalAttachment('cover', 'LocalVid123', 'image/png', image, 'fixture')).code,
    200,
  );
  assert.equal(
    (
      await uploadLocalAttachment(
        'caption',
        'LocalVid123',
        'application/octet-stream',
        Buffer.from('legenda de teste'),
        'fixture',
      )
    ).code,
    200,
  );
  const [[cover, coverOptions], [caption, captionOptions]] = calls;
  assert.equal(cover.pathname, '/upload/youtube/v3/thumbnails/set');
  assert.equal(cover.searchParams.get('videoId'), 'LocalVid123');
  assert.equal(coverOptions.body, image);
  assert.equal(caption.pathname, '/upload/youtube/v3/captions');
  assert.equal(caption.searchParams.get('uploadType'), 'multipart');
  assert.match(captionOptions.headers['Content-Type'], /^multipart\/related; boundary=/);
  assert.match(captionOptions.body.toString(), /"videoId":"LocalVid123","language":"pt-BR"/);
  assert.match(captionOptions.body.toString(), /legenda de teste/);
});
