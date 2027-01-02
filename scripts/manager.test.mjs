import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { readPlan, serialize, blank, calendar } from '../src/app/features/tools/creator/plan.ts';
import {
  groupFiles,
  empty,
  restore,
  resolveProfile,
  createProfile,
  createChannel,
  createPost,
  effective,
  record,
  publicationLink,
  destination,
  dates,
  localDay,
} from '../src/app/features/tools/creator/manager/workspace.ts';
const imports = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.endsWith('/publication-attention.ts') &&
      (specifier === './workspace' || specifier === './youtube-data')
    )
      return nextResolve(specifier + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { publicationAttention, publicationDiagnostic } =
  await import('../src/app/features/tools/creator/manager/publication-attention.ts');
imports.deregister();

function fixture() {
  const w = empty(),
    p = createProfile('Kryven'),
    b = createProfile('BritoDev');
  w.profiles.push(p, b);
  w.active = p.id;
  const y = createChannel('YouTube', '@kryven'),
    t = createChannel('TikTok', '@kryven');
  y.time = '09:10';
  p.channels.push(y, t, createChannel('YouTube', '@outro'));
  b.channels.push(createChannel('YouTube', '@britodev'));
  const plan = readPlan(
    'perfil: kryven\ntitulo: Teste\nredes:\n  YouTube:\n    destino: "@Kryven"\n  TikTok:\n    destino: "@Kryven"\n    descricao: Extra',
  );
  const post = createPost(plan, resolveProfile(w, plan.perfil));
  w.posts.push(post);
  return { w, p, b, post, y, t };
}
test('vínculos sobrevivem a renomeação e restauração, sem entrar em outro perfil', () => {
  const { p, w, y, b, post } = fixture();
  p.name = 'Outro nome';
  y.name = '@novo';
  const copy = restore(JSON.parse(JSON.stringify(w)));
  assert.equal(destination(copy.posts[0], copy.profiles[0], 'YouTube').id, y.id);
  assert.equal(destination(post, b, 'YouTube'), undefined);
  assert.deepEqual(readPlan(serialize(post.plan)), post.plan);
  y.archived = true;
  assert.equal(destination(post, p, 'YouTube'), undefined);
});
test('arquivos antigos e destinos inexistentes não adotam o canal ativo', () => {
  const { w, p } = fixture();
  assert.equal(resolveProfile(w, 'inexistente'), undefined);
  assert.equal(resolveProfile(w, undefined), undefined);
  const old = createPost(readPlan('titulo: Sem destino'), p);
  assert.equal(destination(old, p, 'YouTube'), undefined);
  assert.equal(record(w, old, 'YouTube', 'sent', ''), false);
});
test('aplica perfil, canal, dados gerais e ajustes da rede nesta ordem', () => {
  const { p, post, y } = fixture();
  p.description = 'Perfil';
  p.links = 'https://example.com';
  assert.equal(effective(post, p, 'YouTube').descricao, 'Perfil\n\nhttps://example.com');
  y.description = 'Canal';
  assert.match(effective(post, p, 'YouTube').descricao, /Canal/);
  post.plan.descricao = 'Geral';
  assert.equal(effective(post, p, 'YouTube').descricao, 'Geral');
  assert.equal(effective(post, p, 'TikTok').descricao, 'Extra');
});
test('estados são manuais e isolados, inclusive em caso de falha e nova tentativa', () => {
  const { w, post } = fixture();
  assert.equal(record(w, post, 'YouTube', 'scheduled', ''), false);
  post.plan.data = '2027-03-31T09:10';
  assert.equal(record(w, post, 'YouTube', 'scheduled', 'ok'), true);
  assert.equal(record(w, post, 'TikTok', 'failed', 'falha'), true);
  assert.equal(record(w, post, 'TikTok', 'sent', '123'), true);
  assert.equal(record(w, post, 'TikTok', 'sent', '123'), false);
  assert.equal(post.states.YouTube, 'scheduled');
  assert.equal(w.events.length, 3);
  assert.equal(restore(w).posts[0].states.TikTok, 'sent');
  assert.equal(calendar(post.plan).match(/BEGIN:VEVENT/g).length, 2);
});
test('backup inválido é rejeitado sem alterar os dados', () => {
  const { w } = fixture();
  assert.throws(() => restore({ ...w, version: 0 }));
  assert.throws(() => restore({ ...w, secret: 'x' }));
  assert.throws(() => restore({ ...w, profiles: [] }));
  assert.throws(() => restore({ ...w, posts: [...w.posts, ...w.posts] }));
  assert.equal(w.posts.length, 1);
});
test('dias locais cruzam mês e ano', () => {
  const start = new Date(2027, 0, 1);
  const week = dates(start, true);
  assert.equal(localDay(week[0]), '2026-12-28');
  assert.equal(localDay(week[6]), '2027-01-03');
  assert.equal(dates(start, false).length, 42);
  assert.equal(calendar(blank()), '');
});
test('associa mídias por nome, independente da ordem dos arquivos', () => {
  const files = ['A.srt', 'B.mp4', 'a.mp4', 'B.yaml', 'a.webp'].map((name) => new File([], name));
  const [a, b] = groupFiles(files);
  assert.equal(a.video.name, 'a.mp4');
  assert.equal(a.srt.name, 'A.srt');
  assert.equal(a.cover.name, 'a.webp');
  assert.equal(b.plan.name, 'B.yaml');
  assert.throws(() => groupFiles(files.slice(0, 2)));
  assert.throws(() => groupFiles([...files, files[1]]));
});
test('exporta vários horários no mesmo calendário sem duplicar cabeçalhos', () => {
  const p = { ...blank(), data: '2027-02-03T19:00', redes: { TikTok: {} } };
  const text = calendar([p, p]);
  assert.equal(text.match(/BEGIN:VCALENDAR/g).length, 1);
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 2);
});

test('demo multirrede mantém horários, texto e confirmação separados após restaurar', () => {
  const world = empty();
  const plan = readPlan(
    readFileSync(new URL('../docs/exemplos/piloto-multirrede.yaml', import.meta.url), 'utf8'),
  );
  const profile = createProfile(plan.perfil);
  for (const [network, data] of Object.entries(plan.redes))
    profile.channels.push(createChannel(network, data.destino));
  world.profiles.push(profile);
  const post = createPost(plan, profile);
  world.posts.push(post);
  const reel = 'https://www.instagram.com/reel/exemplo/';
  assert.equal(record(world, post, 'Instagram', 'scheduled', '', reel), true);
  assert.equal(record(world, post, 'Facebook', 'planned', ''), true);
  assert.equal(record(world, post, 'TikTok', 'failed', 'Formato recusado'), true);
  assert.equal(record(world, post, 'TikTok', 'published', '', reel), false);
  assert.equal(
    publicationLink('TikTok', 'https://www.tiktok.com.invalid/@teste/video/1'),
    undefined,
  );
  assert.equal(publicationLink('Instagram', 'javascript:alert(1)'), undefined);
  const result = restore(JSON.parse(JSON.stringify(world)));
  assert.deepEqual(result.posts[0].states, {
    Instagram: 'scheduled',
    Facebook: 'planned',
    TikTok: 'failed',
  });
  assert.equal(result.events.find((e) => e.network === 'Instagram').url, reel);
  assert.equal(
    effective(result.posts[0], result.profiles[0], 'Instagram').data,
    '2031-03-01T11:00',
  );
  assert.equal(effective(result.posts[0], result.profiles[0], 'Facebook').data, '2031-03-01T13:00');
  assert.match(effective(result.posts[0], result.profiles[0], 'TikTok').descricao, /lista de hoje/);
});

test('pendências isolam destinos e usam o fuso do perfil para identificar horário perdido', () => {
  const { w, p, post } = fixture();
  p.timezone = 'America/Sao_Paulo';
  post.plan.data = '2027-01-01T18:00';
  assert.equal(record(w, post, 'TikTok', 'planned', ''), true);
  assert.equal(record(w, post, 'YouTube', 'planned', ''), true);
  const queue = [
    { id: 'job', post: post.id, title: 'Teste', state: 'scheduled', updated: post.updated },
  ];
  const attention = (clock) => publicationAttention(w, queue, new Map(), 'UTC', Date.parse(clock));
  assert.deepEqual(attention('2027-01-01T20:59:59Z'), []);
  assert.deepEqual(
    attention('2027-01-01T21:01:00Z').map(({ network, reason }) => [network, reason]),
    [['TikTok', 'attentionLate']],
  );
});

test('fila sinaliza a causa e ignora estados normais, mesmo se a publicação saiu da lista', () => {
  const { w, post } = fixture();
  w.posts = [];
  const jobs = [
    'permission_required',
    'expired',
    'unconfirmed',
    'sent',
    'queued',
    'constructor',
  ].map((state) => ({ id: state, post: post.id, title: 'Teste', state, updated: post.updated }));
  assert.deepEqual(
    publicationAttention(w, jobs, new Map(), 'UTC', Date.now()).map(({ reason }) => reason),
    ['attentionPermission', 'attentionMediaExpired', 'attentionUnconfirmed'],
  );
});

test('diagnóstico inclui estados e horários sem notas, links, conteúdo ou dados de outros posts', () => {
  const { w, post } = fixture();
  assert.equal(record(w, post, 'TikTok', 'failed', '/home/teste/segredo.mp4'), true);
  const event = w.events[0];
  const jobs = [
    { id: 'job', post: post.id, title: 'Título privado', state: 'failed', updated: event.at },
  ];
  const raw = publicationDiagnostic(
    post.id,
    [...w.events, { ...event, post: 'outra-publicacao' }],
    jobs,
  );
  const diagnostic = JSON.parse(raw);
  assert.deepEqual(diagnostic.timeline, [{ network: 'TikTok', stage: 'failed', at: event.at }]);
  assert.deepEqual(diagnostic.queue, [{ id: 'job', state: 'failed', at: event.at }]);
  assert.doesNotMatch(raw, /segredo|privado|outra-publicacao/);
});
