import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  check,
  generate,
  formatJson,
  base64,
} from '../src/app/features/tools/devtools/transform.ts';
test('preserva números grandes e strings JSON', () => {
  const raw = '{"id":9007199254740993,"text":"a, b","items":[{},[]]}';
  assert.equal(formatJson(formatJson(raw, false), true), raw);
  assert.throws(() => formatJson('{a}', false));
});
test('Base64 preserva UTF-8', () => assert.equal(base64(base64('Olá 🌐', false), true), 'Olá 🌐'));
test('máscaras e dígitos verificadores', () => {
  assert.equal(check('cep', '01234567', true), '01234-567');
  assert.equal(check('cpf', '52998224725', true), '529.982.247-25');
  assert.equal(check('cnpj', '12abc34501de35', true), '12.ABC.345/01DE-35');
  assert.equal(check('cnpj', '04.252.011/0001-10', false), '04252011000110');
  assert.throws(() => check('cpf', '11111111111', false));
  assert.throws(() => check('cnpj', '12abc34501de34', false));
  for (const kind of ['cpf', 'cnpj'])
    for (const alpha of [true, false]) check(kind, generate(kind === 'cpf', alpha, true), false);
});
