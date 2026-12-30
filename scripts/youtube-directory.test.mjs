import test from 'node:test';
import assert from 'node:assert/strict';
import {
  entry,
  readDirectory,
  upsert,
  matchesChannel,
} from '../src/app/features/tools/creator/manager/youtube-directory.ts';
const channel = {
  id: 'UCdemo',
  title: 'Canal',
  handle: '@exemplo',
  photo: '',
  auth: { token: 'secret' },
  counts: { views: 20 },
};
const now = Date.now();
const row = entry(channel, ' Marca antiga ', 'local', now);
test('diretório não persiste token, estatísticas ou dados de sessão', () => {
  assert.deepEqual(row, {
    id: 'UCdemo',
    title: 'Canal',
    handle: '@exemplo',
    photo: '',
    alias: 'Marca antiga',
    localId: 'local',
    updated: now,
  });
  const raw = JSON.stringify([{ ...row, token: 'secret' }, row]);
  assert.deepEqual(readDirectory(raw, now), [row]);
  assert.deepEqual(readDirectory(raw, now + 30 * 86400000), []);
  assert.deepEqual(readDirectory('invalid'), []);
});
test('mesmo ID atualiza o nome sem duplicar, outro ID não pode tomar o vínculo', () => {
  const newer = entry({ ...channel, title: 'Novo' }, row.alias, row.localId);
  assert.deepEqual(upsert([row], newer), [newer]);
  assert.throws(() => upsert([row], { ...row, id: 'UCother' }), /linked/);
});
test('vínculo por ID prevalece sobre arroba antiga e exige destino correto', () => {
  const local = { id: 'local', name: 'Exemplo' };
  assert.ok(matchesChannel([], local, channel));
  assert.ok(matchesChannel([row], local, { ...channel, handle: '@novo' }));
  assert.ok(!matchesChannel([row], local, { ...channel, id: 'UCwrong' }));
  assert.ok(!matchesChannel([row], { ...local, id: 'other' }, channel));
});
test('rascunho sem canal não corresponde a uma conta conectada', () => {
  assert.equal(matchesChannel([row], undefined, channel), false);
});
