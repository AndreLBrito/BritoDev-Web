import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../worker/index.js';

const formPath = '/pt-br';
const sourcePath = '/pt-br/ferramentas/cpf';
const post = (name, properties) =>
  worker.fetch(
    new Request('https://britodev.com.br/api/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, properties }),
    }),
    {},
  );

test('Worker registra a origem e descarta campos não autorizados nos eventos', async (context) => {
  const logged = context.mock.method(console, 'log', () => {});
  for (const [name, page, detail] of [
    ['tool_use', sourcePath, { action: 'run' }],
    ['cta_click', sourcePath, { cta: 'tool_project_contact' }],
    ['contact_form_submit', formPath, { status: 'success' }],
  ]) {
    const r = await post(name, {
      page,
      language: 'pt-BR',
      sourcePage: sourcePath + '/',
      ...detail,
      email: 'injetado@example.com',
      contents: 'dados do visitante',
    });
    assert.equal(r.status, 204);
    const line = logged.mock.calls.at(-1).arguments[0];
    const event = JSON.parse(line);
    assert.equal(event.name, name);
    assert.deepEqual(event.properties, {
      page,
      sourcePage: sourcePath,
      language: 'pt-BR',
      sourceLanguage: 'pt-BR',
      ...detail,
    });
    assert.ok(!line.includes('injetado') && !line.includes('dados do visitante'));
  }
  const invalid = await post('tool_use', {
    page: sourcePath,
    sourcePage: sourcePath + '?email=private',
    language: 'pt-BR',
    action: 'run',
  });
  assert.equal(invalid.status, 400);
  assert.equal(logged.mock.calls.length, 3);
});
