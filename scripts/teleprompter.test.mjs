import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitScript, duration } from '../src/app/features/tools/teleprompter/script-parser.ts';

test('preserva a pontuação, os números e as quebras manuais', () => {
  assert.deepEqual(splitScript('  Valor 3.14. Tudo certo?\n\nPrimeiro\nSegundo! '), [
    'Valor 3.14.',
    'Tudo certo?',
    'Primeiro',
    'Segundo!',
  ]);
  assert.deepEqual(splitScript('  \n  '), []);
});
test('divide textos longos sem perder nem duplicar palavras', () => {
  const text =
    'Uma ideia começa com uma pergunta, mas só ganha força quando a gente decide olhar com calma para o que ainda não entende.';
  const lines = splitScript(text);
  assert.ok(lines.every((line) => line.split(' ').length <= 12));
  assert.equal(lines.join(' '), text);
  assert.equal(lines[0], 'Uma ideia começa com uma pergunta,');
});
test('respeita o ritmo, a pausa de fim de frase e o tempo mínimo', () => {
  assert.ok(duration('mais uma frase', 80) > duration('mais uma frase', 150));
  assert.ok(duration('mais uma frase.', 110) > duration('mais uma frase', 110));
  assert.equal(duration('Sim.', 220), 1.2);
});
