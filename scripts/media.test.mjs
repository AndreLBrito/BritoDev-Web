import { Timeline } from '../src/app/features/tools/media/timeline.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  captions,
  selection,
  audible,
  stamp,
  command,
} from '../src/app/features/tools/media/editing.ts';
test('mantém ou exclui um trecho sem criar segmentos vazios', () => {
  assert.deepEqual(selection(6, 1, 4, false), [{ start: 1, end: 4 }]);
  assert.deepEqual(selection(6, 1, 4, true), [
    { start: 0, end: 1 },
    { start: 4, end: 6 },
  ]);
  assert.deepEqual(selection(6, 0, 3, true), [{ start: 3, end: 6 }]);
  for (const args of [
    [6, 0, 6, true],
    [6, 3, 2, false],
    [6, -1, 4, false],
    [6, 0, 7, false],
  ])
    assert.deepEqual(selection(...args), []);
});
test('remove pausas longas, preserva as curtas e protege as bordas da fala', () => {
  const pcm = new Int16Array(64000);
  const ranges = [{ start: 0, end: 4 }];
  assert.deepEqual(audible(pcm, ranges, -40, 0.6), []);
  pcm.fill(8000, 0, 16000);
  pcm.fill(8000, 32000, 64000);
  pcm.fill(0, 48000, 50000);
  assert.deepEqual(audible(pcm, ranges, -40, 0.6), [
    { start: 0, end: 1.1 },
    { start: 1.9, end: 4 },
  ]);
  assert.deepEqual(audible(pcm, ranges, -40, 1.5), ranges);
});
test('sincroniza os cortes de vídeo e áudio nos mesmos quadros', () => {
  const args = command('mp4', selection(5, 1, 2, true), true, 0, false, 480, 10);
  for (const opt of ['-af', '-vf'])
    assert.match(args[args.indexOf(opt) + 1], /gte\(n,0\)\*lt\(n,30\)\+gte\(n,60\)\*lt\(n,150\)/);
});
test('formata milissegundos e exporta legendas nos três formatos', () => {
  const cues = [{ start: 1.25, end: 2.5, text: 'Olá' }];
  assert.equal(stamp(3599.9999), '01:00:00.000');
  assert.equal(captions(cues, 'srt'), '1\n00:00:01,250 --> 00:00:02,500\nOlá\n');
  assert.equal(captions(cues, 'vtt'), 'WEBVTT\n\n00:00:01.250 --> 00:00:02.500\nOlá\n');
  assert.equal(captions(cues, 'txt'), 'Olá');
});

test('montagem preserva as posições originais depois de mover, recortar e desfazer', () => {
  const track = new Timeline(10);
  track.split(3);
  track.split(7);
  track.move(2, -1);
  track.trim(2, 7, false);
  assert.deepEqual(track.clips, [
    { start: 0, end: 2 },
    { start: 4, end: 7 },
  ]);
  assert.equal(track.duration, 5);
  track.undo();
  assert.deepEqual(track.clips, [
    { start: 0, end: 3 },
    { start: 7, end: 10 },
    { start: 3, end: 7 },
  ]);
  track.redo();
  assert.equal(track.duration, 5);
  track.trim(1, 4, true);
  assert.deepEqual(track.clips, [
    { start: 1, end: 2 },
    { start: 4, end: 6 },
  ]);
  track.undo();
  track.split(1);
  assert.equal(track.canRedo, false);
});
