import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const context = { URL };
runInNewContext(
  readFileSync(new URL('../extensions/schizosync/core.js', import.meta.url), 'utf8'),
  context,
);
const { studioChannel, youtubePage, backendOrigin, avatarAddress, requests } =
  context.SchizoSyncExtension;
const channel = 'UCabcdefghijklmnopqrstuv';

test('o canal do vídeo ou da página pública não vira canal ativo', () => {
  assert.equal(studioChannel('https://studio.youtube.com/channel/' + channel + '/videos'), channel);
  assert.equal(studioChannel('https://studio.youtube.com/videos?' + channel), '');
  assert.equal(studioChannel('https://www.youtube.com/channel/' + channel), '');
  assert.equal(studioChannel('https://www.youtube.com/watch?v=' + channel), '');
  assert.equal(studioChannel('https://studio.youtube.com.example/channel/' + channel), '');
  assert.equal(youtubePage('https://www.youtube.com/watch?v=x'), true);
  assert.equal(youtubePage('https://studio.youtube.com.example/'), false);
});

test('cada aba descarta uma resposta atrasada após mudar de canal ou de período', () => {
  const first = requests();
  const second = requests();
  const old = first.begin();
  const independent = second.begin();
  const current = first.begin();
  assert.equal(first.accepts(old), false);
  assert.equal(first.accepts(current), true);
  first.cancel();
  assert.equal(first.accepts(current), false);
  assert.equal(second.accepts(independent), true);
});

test('endereço HTTPS e imagens usam origens validadas', () => {
  assert.equal(backendOrigin('https://localhost:7282/'), 'https://localhost:7282');
  for (const value of [
    'http://localhost',
    'https://user:pw@localhost',
    'https://localhost/api',
    'https://localhost/#x',
  ])
    assert.equal(backendOrigin(value), '');
  assert.equal(avatarAddress('https://yt3.ggpht.com/sample'), 'https://yt3.ggpht.com/sample');
  assert.equal(avatarAddress('https://yt3.ggpht.com.example/sample'), '');
  assert.equal(avatarAddress('data:image/png;base64,AAAA'), '');
});
