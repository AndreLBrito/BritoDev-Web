import test from 'node:test';
import assert from 'node:assert/strict';
import { readSessions } from '../src/app/features/tools/creator/manager/youtube-session.ts';

test('reload keeps the selected read session, respecting client, channel and expiry', (t) => {
  const data = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (k, v) => data.set(k, v),
      removeItem: (k) => data.delete(k),
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else delete globalThis.sessionStorage;
  });
  const sessions = readSessions('app');
  const auth = { token: 'fake', until: Date.now() + 60000 };
  sessions.save('one', { ...auth, extra: 'ignored' });
  sessions.save('two', auth);
  sessions.select('two');
  const reload = readSessions('app');
  assert.equal(reload.active(), 'two');
  assert.deepEqual(reload.read('one'), auth);
  assert.equal(readSessions('other').read('one'), undefined);
  reload.remove('one');
  assert.equal(reload.read('one'), undefined);
  assert.deepEqual(reload.read('two'), auth);
  assert.equal(reload.active(), 'two');
  const info = { id: 'two', counts: { at: Date.now() } };
  reload.cache({ info, auth, list: [], days: [] });
  t.mock.method(Date, 'now', () => auth.until);
  assert.equal(reload.read('two'), undefined);
  assert.equal(reload.active(), 'two');
  assert.deepEqual(reload.snapshot('two'), { info, list: [], days: [] });
  assert.ok(!JSON.stringify([...data.values()]).includes('fake'));
  reload.remove('two');
  assert.equal(data.size, 0);
});
