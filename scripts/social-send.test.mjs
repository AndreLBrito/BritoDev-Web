import test from 'node:test';
import assert from 'node:assert/strict';
import { empty, prepareProfile } from '../src/app/features/tools/creator/manager/workspace.ts';
const channel = { rede: 'YouTube', canal: '@demo', horario: '06:00', privacidade: 'public' };
const request = {
  versao: 1,
  perfil: 'Demo',
  canais: [channel],
  biblioteca: ['#tema'],
  links: ['https://example.org/'],
};
test('prévia não grava e atualização preserva configurações e IDs', () => {
  const db = empty();
  const { profile } = prepareProfile(db, request);
  assert.equal(db.profiles.length, 0);
  db.profiles.push(profile);
  const before = structuredClone(db);
  const result = prepareProfile(db, {
    ...request,
    canais: [{ rede: 'YouTube', canal: 'DEMO', descricao: 'Texto' }],
  });
  assert.deepEqual(db, before);
  assert.equal(result.changes.length, 1);
  assert.deepEqual(result.profile.channels, [{ ...profile.channels[0], description: 'Texto' }]);
  assert.equal(prepareProfile(db, request).changes.length, 0);
});
test('recusa campos extras, canais duplicados e destinos arquivados', () => {
  const db = empty();
  for (const patch of [
    { posts: [] },
    { canais: [channel, channel] },
    { links: ['javascript:alert(1)'] },
    { canais: [{ ...channel, privacidade: 'restricted' }] },
  ]) {
    assert.throws(() => prepareProfile(db, { ...request, ...patch }));
  }
  const { profile } = prepareProfile(db, request);
  profile.channels[0].archived = true;
  db.profiles.push(profile);
  assert.throws(() => prepareProfile(db, request));
});
