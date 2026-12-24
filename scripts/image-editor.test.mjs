import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dimensions,
  selection,
  validSize,
} from '../src/app/features/tools/image-editor/geometry.ts';
test('recorte funciona nos dois sentidos', () => {
  const a = { x: 3, y: 5 },
    b = { x: 83, y: 55 };
  assert.deepEqual(selection(a, b), { ...a, width: 80, height: 50 });
  assert.deepEqual(selection(a, b), selection(b, a));
});
test('rotação troca os eixos apenas em quartos de volta ímpares', () => {
  const r = { width: 80, height: 50 };
  for (const angle of [90, 270]) assert.deepEqual(dimensions(r, angle), { width: 50, height: 80 });
  assert.deepEqual(dimensions(r, 180), r);
});
test('impede dimensões vazias, fracionárias e arquivos excessivos', () => {
  assert.ok(validSize(6000, 4000));
  for (const w of [0, -1, 1.2, 6001, Infinity]) assert.ok(!validSize(w, 4000));
  assert.ok(!validSize(16385, 1));
});
