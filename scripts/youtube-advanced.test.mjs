import test from 'node:test';
import assert from 'node:assert/strict';
import { transfer } from '../src/app/features/tools/creator/manager/youtube-transfer.ts';
import {
  csv,
  intervalDays,
  metadata,
  summarize,
} from '../src/app/features/tools/creator/manager/youtube-data.ts';
const nop = async () => {};
const file = new Blob(['abcdef']);
test('resume after server interruption from confirmed offset without restarting', async () => {
  const ranges = [],
    progress = [];
  const result = await transfer(
    file,
    async (h, b) => {
      ranges.push(h['Content-Range']);
      if (ranges.length === 1) return new Response(null, { status: 503 });
      if (ranges.length === 2)
        return new Response(null, { status: 308, headers: { Range: 'bytes=0-2' } });
      assert.equal(await b.text(), 'def');
      return Response.json({ id: 'ok' });
    },
    (n) => progress.push(n),
    false,
    nop,
  );
  assert.equal((await result.json()).id, 'ok');
  assert.deepEqual(ranges, ['bytes 0-5/6', 'bytes */6', 'bytes 3-5/6']);
  assert.deepEqual(progress, [50, 100]);
});
test('lost response checks completed session without another upload', async () => {
  let sends = 0;
  await transfer(
    file,
    async (h, b) => {
      if (b) {
        sends++;
        throw new TypeError('offline');
      }
      return Response.json({ id: 'done' });
    },
    nop,
    false,
    nop,
  );
  assert.equal(sends, 1);
});
test('chunking, retry limits and permanent failures', async () => {
  let count = 0;
  await transfer(
    new Blob([new Uint8Array(4194305)]),
    async (h, b) => {
      if (++count === 1) {
        assert.equal(b.size, 4194304);
        return new Response(null, { status: 308, headers: { Range: 'bytes=0-4194303' } });
      }
      assert.equal(b.size, 1);
      return Response.json({});
    },
    nop,
    false,
    nop,
  );
  assert.equal(count, 2);
  count = 0;
  await assert.rejects(
    transfer(
      file,
      async () => {
        count++;
        return new Response(null, { status: 500 });
      },
      nop,
      true,
      nop,
    ),
    /interrupted/,
  );
  assert.equal(count, 4);
  await assert.rejects(
    transfer(file, async () => new Response(null, { status: 401 }), nop, true, nop),
    /401/,
  );
});
test('calendar intervals, exports, scheduling and interaction totals', () => {
  const span = (a, b) => intervalDays(a, b, '2024-01-01', '2026-01-01');
  assert.equal(span('2025-01-01', '2025-12-31'), 365);
  assert.equal(span('2024-01-01', '2024-12-31'), 0);
  assert.equal(span('2025-01-01', '2025-01-01'), 1);
  assert.equal(span('2025-01-02', '2025-01-01'), 0);
  assert.equal(
    summarize([{ day: '2025-01-02', likes: 3, comments: 1, shares: 2 }], 1).interactions,
    6,
  );
  assert.ok(csv([{ title: '=1+"2"' }]).includes(`"'=1+""2"""`));
  const status = metadata('Scheduled', '', 'schedule', 'no', '2030-01-01T12:00:00-03:00', 0).status;
  assert.equal(status.publishAt, '2030-01-01T15:00:00.000Z');
  assert.equal(status.privacyStatus, 'private');
});
