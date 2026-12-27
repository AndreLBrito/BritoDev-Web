import test from 'node:test';
import assert from 'node:assert/strict';
import { recover, reference } from '../src/app/features/tools/creator/manager/local-media.ts';

const file = { name: 'video.mp4', size: 25, lastModified: 78 };
test('recupera mídia sem pedir permissão automaticamente', async () => {
  let requests = 0;
  const handle = {
    queryPermission: async () => 'prompt',
    requestPermission: async () => {
      requests++;
      return 'granted';
    },
    getFile: async () => file,
  };
  const ref = reference(handle, file);
  assert.equal(await recover(ref, false), 'prompt');
  assert.equal(requests, 0);
  assert.equal(await recover(ref, true), file);
  assert.equal(requests, 1);
  handle.queryPermission = async () => 'granted';
  assert.equal(await recover(ref, false), file);
  assert.equal(requests, 1);
});
test('não associa mídia alterada ou sem permissão', async () => {
  const handle = { queryPermission: async () => 'denied', getFile: async () => assert.fail() };
  const ref = reference(handle, file);
  assert.equal(await recover(ref, false), undefined);
  handle.queryPermission = async () => 'granted';
  for (const diff of [{ size: 22 }, { lastModified: 89 }, { name: 'novo.mp4' }]) {
    handle.getFile = async () => ({ ...file, ...diff });
    assert.equal(await recover(ref, false), undefined);
  }
  handle.getFile = async () => {
    throw new DOMException('Missing', 'NotFoundError');
  };
  await assert.rejects(recover(ref, false), { name: 'NotFoundError' });
});
