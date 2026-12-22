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
