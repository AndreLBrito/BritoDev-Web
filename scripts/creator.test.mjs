import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readPlan,
  serialize,
  example,
  content,
  calendar,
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

test('aceita hashtags manuscritas', () =>
  assert.equal(readPlan('hashtags: #teste #video').hashtags, '#teste #video'));
