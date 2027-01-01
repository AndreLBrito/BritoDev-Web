import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const context = { URL };
runInNewContext(
  readFileSync(new URL('../extensions/schizosync/core.js', import.meta.url), 'utf8'),
  context,
);
const {
  studioChannel,
  youtubePage,
  backendOrigin,
  avatarAddress,
  avatarChannel,
  barPlacement,
  accountChannel,
  metricSelection,
  requests,
  platform,
  postReference,
  accountReference,
  accountMatch,
  preferenceKey,
} = context.SchizoSyncExtension;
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

test('reconhece somente o avatar de um único canal autorizado, independentemente do tamanho da imagem', () => {
  const avatar = 'https://yt3.ggpht.com/ytc/uploaded_picture_fixture_ABC123=s88-c-k';
  const sameAvatar =
    'https://yt3.googleusercontent.com/ytc/uploaded_picture_fixture_ABC123=s32-c-k';
  const channels = [{ id: channel, avatar }];
  assert.equal(avatarChannel(sameAvatar, channels), channel);
  assert.equal(avatarChannel(sameAvatar, [...channels, { id: 'duplicate', avatar }]), '');
  assert.equal(avatarChannel('https://yt3.googleusercontent.com/a/shared', channels), '');
  assert.equal(
    avatarChannel('https://yt3.googleusercontent.com/UploadedCustomAvatar_A123456=s32-c-k', [
      { id: channel, avatar: 'https://yt3.ggpht.com/UploadedCustomAvatar_A123456=s88-c-k' },
    ]),
    channel,
  );
  assert.equal(accountChannel('https://www.youtube.com/channel/' + channel), channel);
  assert.equal(accountChannel('https://www.youtube.com/watch?channel=' + channel), '');
});

test('só aceita métricas configuráveis na barra', () => {
  assert.deepEqual(Array.from(metricSelection(['likes', 'fake', 'likes'])), ['likes']);
  assert.deepEqual(Array.from(metricSelection([])), []);
});

test('aceita posições personalizadas somente dentro dos limites da tela', () => {
  const point = barPlacement({ x: 0.5, y: 1 });
  assert.equal(point.x, 0.5);
  assert.equal(point.y, 1);
  assert.equal(barPlacement({ x: -0.01, y: 0.5 }), 'auto');
  assert.equal(barPlacement({ x: 0.5, y: Infinity }), 'auto');
  assert.equal(barPlacement('left'), 'left');
});

test('a página atual vira referência de publicação, nunca identidade da conta', () => {
  assert.equal(platform('https://www.instagram.com/reel/ABC_test/?igsh=a'), 'Instagram');
  assert.equal(platform('https://business.facebook.com/latest/home?asset_id=123456'), 'Facebook');
  assert.equal(platform('https://www.tiktok.com.evil/@criador/video/123456'), '');
  assert.equal(
    postReference('Instagram', 'https://www.instagram.com/reel/ABC_test/?igsh=a'),
    'ABC_test',
  );
  assert.equal(postReference('Facebook', 'https://www.facebook.com/watch/?v=123456'), '123456');
  assert.equal(postReference('TikTok', 'https://www.tiktok.com/@criador/video/123456'), '123456');
  assert.equal(
    postReference('YouTube', 'https://www.youtube.com/watch?v=DemoVid0001&list=ignored'),
    'DemoVid0001',
  );
  assert.equal(
    postReference('YouTube', 'https://www.youtube.com/watch?v=DemoVid0001&v=DemoVid0002'),
    '',
  );
  assert.equal(postReference('Instagram', 'https://fake.example/reel/ABC_test'), '');
  assert.equal(accountReference('TikTok', 'https://www.tiktok.com/@criador/video/123456'), '');
  assert.equal(accountReference('Instagram', 'https://www.instagram.com/reel/ABC_test/'), '');
  assert.equal(
    accountReference('Facebook', 'https://business.facebook.com/latest/home?asset_id=123456'),
    '123456',
  );
});

test('só vincula identidade a um cadastro único e mantém preferências por rede', () => {
  const account = accountReference('Instagram', 'https://www.instagram.com/Criador/');
  const destination = { id: 'first', title: '@criador' };
  assert.equal(accountMatch('Instagram', account, [destination]), 'first');
  assert.equal(accountMatch('Instagram', account, [{ title: 'Criador', id: 'first' }]), '');
  assert.equal(
    accountMatch('Instagram', account, [destination, { ...destination, id: 'second' }]),
    '',
  );
  assert.equal(preferenceKey('placement', 'YouTube'), 'schizosync-placement');
  assert.notEqual(preferenceKey('placement', 'Instagram'), preferenceKey('placement', 'Facebook'));
  assert.deepEqual(Array.from(metricSelection(['tracked', 'views', 'failed'], 'TikTok')), [
    'tracked',
    'failed',
  ]);
});
