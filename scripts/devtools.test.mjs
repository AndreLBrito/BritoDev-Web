import { convert, sql, csv, casing } from '../src/app/features/tools/devtools/conversions.ts';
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

test('SQL preserva aspas e exige identificador no UPDATE', () => {
  const data = [{ id: 1, name: "O'Brien" }];
  assert.match(sql('insert', data, 'items', 'id'), /O''Brien/);
  assert.throws(() => sql('update', data, 'items', 'code'));
  assert.match(sql('update', data, 'items', 'id'), /WHERE "id" = 1;/);
});
test('CSV preserva documentos e não abre fórmulas', async () => {
  const raw = csv([{ code: '001', value: '=1+1', name: 'A,B' }]);
  assert.deepEqual(JSON.parse(await convert('json', raw, '', '')), [
    { code: '001', value: "'=1+1", name: 'A,B' },
  ]);
  assert.equal(casing('dataCadastro', 'snake'), 'data_cadastro');
});
test('XML recusa DTD e mantém zeros à esquerda', async () => {
  await assert.rejects(convert('fromxml', '<!DOCTYPE x><x/>', '', ''));
  assert.deepEqual(JSON.parse(await convert('fromxml', '<x>001</x>', '', '')), { x: '001' });
});

test('TypeScript infere o usuário, endereço e todos os projetos', async () => {
  const input = {
    usuario: {
      id: 1042,
      ativo: true,
      endereco: { cidade: 'Cariacica' },
      tags: ['dev'],
      projetos: [
        { nome: 'A', prioridade: 1 },
        { nome: 'B', prioridade: null, status: 'ativo' },
      ],
    },
  };
  const output = await convert('ts', JSON.stringify(input), '', '');
  for (const field of [
    'usuario: Usuario;',
    'id: number;',
    'ativo: boolean;',
    'endereco: Endereco;',
    'cidade: string;',
    'tags: string[];',
    'projetos: Projetos[];',
    'prioridade: number | null;',
    'status?: string;',
  ])
    assert.ok(output.includes(field), field);
  assert.ok(!output.includes('unknown'));
});
test('TypeScript preserva listas na raiz e diferencia nomes repetidos', async () => {
  const output = await convert(
    'ts',
    '[{"a-b":{"x":1},"a_b":{"y":2},"tags":[]},{"tags":[1,"x"]}]',
    '',
    '',
  );
  for (const field of [
    'Root = Item[]',
    '"a-b"?: AB;',
    'a_b?: AB2;',
    'tags: Array<number | string>;',
  ])
    assert.ok(output.includes(field), field);
});

test('localiza erros JSON com quebras de linha e mantém o conteúdo original', () => {
  const source = '{\r\n  "nome": "Teste",\r\n  "idade": }';
  assert.throws(() => formatJson(source, false), { line: 3, column: 12 });
  assert.throws(() => formatJson('{"id":', true), { line: 1, column: 7 });
  assert.throws(() => formatJson('{"id": 1,}', true), { line: 1, column: 10 });
  assert.equal(formatJson('{ "nome": "Teste" }', false), '{\n  "nome": "Teste"\n}');
});

test('gera tipos numéricos e de texto para classes e records C#', async () => {
  const input = '{"nome":"Teste","idade":30,"total":1.5,"contador":2147483648,"pequeno":1e-40}';
  for (const operation of ['cs', 'record']) {
    const model = await convert(operation, input, '', '');
    for (const property of [
      'string? Nome',
      'int Idade',
      'decimal Total',
      'long Contador',
      'double Pequeno',
    ])
      assert.ok(model.includes(property), property);
  }
});
