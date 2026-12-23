import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VoiceTracker, grammar } from '../src/app/features/tools/teleprompter/voice-tracker.ts';
test('acompanha a voz sem avançar duas vezes com resultados parciais repetidos', () => {
  const t = new VoiceTracker(['Você já reparou', 'que crianças perguntam?']);
  assert.equal(t.accept('', false).word, 0);
  assert.equal(t.accept('voce ja', false).word, 2);
  assert.equal(t.accept('voce ja', false).word, 2);
  assert.deepEqual(t.accept('você já reparou que', true), { line: 1, word: 1, finished: false });
  assert.equal(t.accept('crianças perguntam', true).finished, true);
});
test('permite repetição, pequena omissão e retomada manual', () => {
  const t = new VoiceTracker(['Um passo de cada vez', 'Agora continue']);
  t.accept('um passo', true);
  assert.equal(t.accept('passo', false).word, 2);
  assert.equal(t.accept('passo cada', true).word, 4);
  t.seek(1);
  assert.equal(t.accept('agora', true).word, 1);
  t.resume();
  assert.equal(t.accept('continue', false).finished, true);
  t.seek(0);
  assert.equal(t.accept('[unk]', false).word, 0);
});
test('restringe o vocabulário ao texto normalizado com opção para sons desconhecidos', () => {
  assert.deepEqual(JSON.parse(grammar(['Olá, mundo!', 'Olá mundo.'])), ['olá mundo', '[unk]']);
});

test('retoma com duas palavras curtas depois de uma falha sem avançar no silêncio', () => {
  const t = new VoiceTracker(['Pare aqui', 'e eu continuo']);
  assert.equal(t.accept('pare [unk] e', false).word, 1);
  assert.equal(t.accept('pare [unk] e', false).word, 1);
  assert.deepEqual(t.accept('pare [unk] e eu', true), { line: 1, word: 2, finished: false });
  assert.equal(t.accept('', false).word, 2);
});
test('só recupera uma lacuna maior quando duas palavras próximas confirmam a posição', () => {
  const t = new VoiceTracker(['Hoje vamos falar sobre a', 'origem da filosofia']);
  assert.equal(t.accept('hoje origem', false).word, 1);
  assert.deepEqual(t.accept('hoje origem da', false), { line: 1, word: 2, finished: false });
  assert.equal(t.accept('hoje origem da filosofia', true).finished, true);
});
test('descarta pistas antigas em correções, mudanças de trecho e retomadas', () => {
  const t = new VoiceTracker(['Ontem e eu leio', 'Hoje e eu volto']);
  t.accept('e', false);
  t.seek(1);
  assert.equal(t.accept('eu', true).word, 0);
  t.accept('e', false);
  t.resume();
  assert.equal(t.accept('eu', true).word, 0);
  t.accept('e', false);
  assert.equal(t.accept('eu', false).word, 0);
});
