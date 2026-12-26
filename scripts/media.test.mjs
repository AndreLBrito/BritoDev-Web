import { buildCues, speechGain } from '../src/app/features/tools/media/alignment.ts';
import { Timeline } from '../src/app/features/tools/media/timeline.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fades,
  captionIssue,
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

test('mantém pausas manuais durante cortes, reordenação e remoção automática', () => {
  const t = new Timeline(4);
  assert.equal(t.insertPause(1, 1.25), 1);
  assert.equal(t.duration, 5.25);
  const gap = t.clips[1];
  assert.equal(gap.silence, true);
  assert.deepEqual(audible(new Int16Array(64000), t.clips, -40, 0.6), [gap]);
  t.split(1.5);
  assert.equal(t.clips[2].silence, true);
  t.move(2, 1);
  t.duplicate(3);
  assert.equal(t.duration, 6);
  t.undo();
  assert.equal(t.duration, 5.25);
  t.trim(1, 1.5, true);
  assert.deepEqual(t.clips, [{ start: 0, end: 0.5, silence: true }]);
});
test('insere pausas nas pontas e mantém o ganho ao dividir um trecho', () => {
  const t = new Timeline(3);
  t.replaceClip(0, { ...t.clips[0], volume: -6 });
  t.insertPause(0, 1);
  t.insertPause(t.duration, 2);
  t.split(2);
  assert.deepEqual(
    t.clips.map((c) => c.volume),
    [undefined, -6, -6, undefined],
  );
  assert.equal(t.insertPause(7, 1), -1);
  assert.equal(t.insertPause(0, NaN), -1);
  assert.equal(t.duration, 6);
});

test('cola no cursor sem modificar os trechos de origem e permite desfazer', () => {
  const timeline = new Timeline(4);
  const copy = [
    { start: 2, end: 3, volume: -3, fadeIn: 0.1 },
    { start: 0, end: 0.5, silence: true },
  ];
  assert.equal(timeline.paste(1, copy), true);
  assert.deepEqual(timeline.clips, [{ start: 0, end: 1 }, ...copy, { start: 1, end: 4 }]);
  assert.equal(timeline.duration, 5.5);
  timeline.undo();
  assert.equal(timeline.duration, 4);
  assert.equal(timeline.paste(1, [{ start: 0, end: 1800 }]), false);
});
test('limita os fades ao tamanho do trecho e mantém entrada e saída na exportação', () => {
  const clip = { start: 2, end: 3, fadeIn: 1, fadeOut: 1 };
  assert.deepEqual(fades(clip), { enter: 0.5, exit: 0.5 });
  const args = command('wav', [clip], true, 0, false, 480, 10).join(' ');
  assert.match(args, /afade=t=in:d=0.500000/);
  assert.match(args, /afade=t=out:st=0.500000/);
});

test('identifica a linha que impede a exportação das legendas', () => {
  const items = Array.from({ length: 37 }, (_, start) => ({ start, end: start + 1, text: 'Olá' }));
  items[36].text = ' ';
  assert.equal(captionIssue(items, 'srt').index, 36);
  assert.equal(captionIssue(items, 'srt').key, 'cueEmpty');
  items.pop();
  assert.equal(captionIssue(items, 'srt'), null);
  items[1].start = 0.5;
  assert.equal(captionIssue(items, 'vtt').key, 'cueOverlap');
  assert.equal(captionIssue(items, 'txt'), null);
  items[1].start = NaN;
  assert.equal(captionIssue(items, 'srt').key, 'cueStart');
  items[1].start = 1.99999;
  assert.equal(captionIssue(items, 'srt').key, 'cueEnd');
});

function words(s) {
  return s.split(' ').map((word, i) => ({ word, start: i / 3, end: (i + 1) / 3, conf: 0.95 }));
}
test('alinha o roteiro à fala e preserva os limites de tempo', () => {
  const source = words('isso parece o video para voce');
  const result = buildCues(source, 'Isso parece óbvio para você?');
  assert.equal(result[0].text, 'Isso parece óbvio para você?');
  assert.equal(result[0].start, 0);
  assert.equal(result[0].end, 2);
  assert.ok(result[0].review);
  assert.equal(captionIssue(result, 'srt'), null);
  assert.equal(buildCues(source, '')[0].text, 'isso parece o video para voce');
});
test('mantém improvisos e recusa roteiro sem correspondência', () => {
  const source = words('hoje eu acho que sim');
  assert.equal(buildCues(source, 'Hoje eu acho sim.')[0].text, 'Hoje eu acho que sim.');
  const other = buildCues(source, 'Texto sem relação.');
  assert.equal(other[0].text, 'hoje eu acho que sim');
  assert.ok(other[0].review);
});
test('respeita pausas e marca baixa confiança', () => {
  const result = buildCues(
    [
      { word: 'sim', start: 0, end: 1 },
      { word: 'sim', start: 3, end: 4, conf: 0.4 },
    ],
    'Sim, sim!',
  );
  assert.equal(result.length, 2);
  assert.equal(result[1].start, 3);
  assert.ok(result[1].review);
});
test('eleva o sinal baixo sem ultrapassar o limite do PCM', () => {
  assert.equal(speechGain(Int16Array.of(0)), 1);
  assert.equal(speechGain(Int16Array.of(500, -6000)), 4);
  assert.equal(speechGain(Int16Array.of(-32768)), 1);
});

test('recupera inícios curtos ausentes sem inserir frases inteiras puladas', () => {
  const result = buildCues(
    words('o ceu e azul precisamos obedecer'),
    'Por que o céu é azul? Por que precisamos obedecer?',
  );
  assert.deepEqual(
    result.map((c) => c.text),
    ['Por que o céu é azul?', 'Por que precisamos obedecer?'],
  );
  assert.equal(captionIssue(result, 'srt'), null);
  assert.ok(result.every((c) => c.review));
  assert.equal(buildCues(words('hoje sim'), 'Hoje. Pulei. Sim.').length, 2);
});
