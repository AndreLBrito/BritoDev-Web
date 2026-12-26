import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test(
  'ponte direta exige autorização, origem e confirmação de gravação',
  { timeout: 10000 },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'social-'));
    const origin = 'http://127.0.0.1:4282';
    const child = spawn(process.execPath, ['scripts/social-direct.mjs'], {
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        SOCIAL_ORIGIN: origin,
        SOCIAL_TEST_PORT: '0',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    t.after(() => {
      child.kill();
      rmSync(home, { recursive: true, force: true });
    });
    const output = String((await once(child.stdout, 'data'))[0]);
    const [, port, code] = output.match(/127\.0\.0\.1:(\d+) · ([a-f0-9]{16})/);
    const token = readFileSync(join(home, '.britodev-social-session'), 'utf8');
    const post = (route, key, site = origin, body) =>
      fetch('http://127.0.0.1:' + port + '/' + route, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, ...(site ? { Origin: site } : {}) },
        body,
      });
    const send = (key) =>
      post('v1/profile', key, null, JSON.stringify({ versao: 1, perfil: 'Teste' }));
    assert.equal((await send('x')).status, 403);
    assert.equal((await send(token)).status, 409);
    assert.equal((await post('pair', code, 'http://localhost:1234')).status, 403);
    const session = await (await post('pair', code)).text();
    assert.equal((await post('pair', code)).status, 403);
    for (const result of ['saved', 'failed']) {
      const next = post('next', session);
      const sent = send(token);
      const { id, data } = await (await next).json();
      assert.equal(data.perfil, 'Teste');
      assert.equal((await post('saved/wrong', session)).status, 409);
      assert.equal((await post(result + '/' + id, session)).status, 204);
      assert.equal((await sent).status, result === 'saved' ? 200 : 409);
    }
    assert.equal((await post('stop', session)).status, 204);
  },
);
