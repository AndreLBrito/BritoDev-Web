import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  readPlan,
  serialize,
  example,
  content,
  calendar,
  UnknownPlanField,
} from '../src/app/features/tools/creator/plan.ts';
test('preserva modelo YAML e JSON', () => {
  for (const json of [true, false]) assert.deepEqual(readPlan(serialize(example, json)), example);
});
test('separa redes, datas e textos', () => {
  const p = readPlan(
    'titulo: A\ndata: 2027-02-02 12:00\nredes:\n  YouTube: {}\n  Instagram:\n    descricao: Outra',
  );
  assert.equal(content(p, 'Instagram').caption, 'A\n\nOutra');
  assert.equal(content(p, 'YouTube').caption, '');
  assert.equal(calendar(p).match(/BEGIN:VEVENT/g).length, 2);
});
test('rejeita rede desconhecida, campo errado e data inexistente', () => {
  for (const s of ['redes: [Outra]', 'data: 2027-02-30 10:00', 'texto: x'])
    assert.throws(() => readPlan(s));
});

test('indica as chaves do modelo ao importar campos desconhecidos', () => {
  for (const input of ['title: Teste', '{"description":"Teste"}']) {
    assert.throws(
      () => readPlan(input),
      (error) =>
        error instanceof UnknownPlanField &&
        ['title', 'description'].includes(error.field) &&
        error.expected.includes('titulo') &&
        error.expected.includes('descricao'),
    );
  }
  assert.throws(
    () => readPlan('redes:\n  YouTube:\n    title: Teste'),
    (error) =>
      error instanceof UnknownPlanField &&
      error.expected.includes('destino') &&
      error.expected.includes('feitoParaCriancas') &&
      !error.expected.includes('perfil'),
  );
});
test('o exemplo YAML disponível para baixar pode ser importado', () => {
  const file = new URL('../public/social-manager.yaml', import.meta.url);
  const plan = readPlan(readFileSync(file, 'utf8'));
  assert.ok(plan.titulo);
  assert.ok(plan.descricao);
  assert.ok(plan.redes.YouTube);
});

test('aceita hashtags manuscritas', () =>
  assert.equal(readPlan('hashtags: #teste #video').hashtags, '#teste #video'));

test('preserva a escolha explícita de conteúdo infantil no YouTube', () => {
  const plan = readPlan('redes:\n  YouTube:\n    feitoParaCriancas: sim');
  assert.equal(plan.redes.YouTube.feitoParaCriancas, 'sim');
  assert.deepEqual(readPlan(serialize(plan)), plan);
  assert.throws(() => readPlan('redes:\n  TikTok:\n    feitoParaCriancas: sim'));
});

test('preserva os caminhos de vídeo, capa e legenda em YAML e JSON', () => {
  const plan = readPlan(
    'titulo: Teste\narquivos:\n  video: /midia/Short final.mp4\n  srt: legenda.srt\n  capa: capa.png',
  );
  assert.deepEqual(plan.arquivos, {
    video: '/midia/Short final.mp4',
    srt: 'legenda.srt',
    capa: 'capa.png',
  });
  assert.deepEqual(readPlan(serialize(plan)), plan);
  assert.deepEqual(readPlan(serialize(plan, true)), plan);
  assert.throws(() => readPlan('arquivos: {link: teste.mp4}'));
});
