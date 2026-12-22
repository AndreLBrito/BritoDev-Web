import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeWave } from '../src/app/features/tools/teleprompter/wave.ts';
test('gera WAV mono PCM de 16 bits com cabeçalho e duração corretos', async () => {
  const blob = encodeWave([new Float32Array(48000)], 48000);
  const view = new DataView(await blob.arrayBuffer());
  assert.equal(blob.type, 'audio/wav');
  assert.equal(await blob.slice(0, 4).text(), 'RIFF');
  assert.equal(await blob.slice(8, 16).text(), 'WAVEfmt ');
  assert.equal(view.getUint32(4, true), blob.size - 8);
  assert.equal(view.getUint32(24, true), 48000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 96000);
});
test('intercala os canais e limita as amplitudes ao intervalo PCM', async () => {
  const blob = encodeWave([Float32Array.of(-2, 0), Float32Array.of(2, -0.5)], 48000);
  const view = new DataView(await blob.arrayBuffer());
  assert.equal(view.getUint16(22, true), 2);
  assert.deepEqual(
    [44, 46, 48, 50].map((offset) => view.getInt16(offset, true)),
    [-32768, 32767, 0, -16384],
  );
});
