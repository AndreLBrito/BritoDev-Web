import assert from 'node:assert/strict';
import { test } from 'node:test';

// Match Angular's resolution of local TypeScript imports when running this suite in Node.
import { registerHooks } from 'node:module';
import { extname } from 'node:path';

const imports = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.includes('/devtools/') &&
      specifier.startsWith('./') &&
      !extname(specifier)
    )
      return nextResolve(specifier + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { format } = await import('../src/app/features/tools/devtools/utilities.ts');
imports.deregister();

test('formata e compacta as cinco linguagens', async () => {
  const samples = {
    sql: "SELECT\n  id,\n  'dois  espaços'\nFROM\n  items;",
    js: 'const total = 1 + 2;',
    css: 'p { color: blue; }',
    html: '<div\n  title="dois  espaços">\n  <p>Texto</p>\n</div>',
    pretty: '<root>\n  <child>dois  espaços</child>\n</root>',
  };
  for (const [type, source] of Object.entries(samples)) {
    const formatted = await format(type, source, false);
    const minified = await format(type, formatted, true);
    assert.ok(minified.length < formatted.length, type);
    assert.equal(await format(type, minified, true), minified, type);
  }
});

test('compacta preservando comentários SQL e conteúdo significativo de HTML e XML', async () => {
  assert.equal(
    await format('sql', "SELECT\n  'a  b',  id -- comentário\n FROM items;", true),
    "SELECT 'a  b', id -- comentário\nFROM items;",
  );
  assert.equal(
    await format('html', '<pre>\n  <b>\n  </b></pre><script>const s = "<b  >";</script>', true),
    '<pre>\n  <b>\n  </b></pre><script>const s = "<b  >";</script>',
  );
  assert.equal(
    await format('pretty', '<x xml:space="preserve">\n  <a/>\n</x>', true),
    '<x xml:space="preserve">\n  <a/>\n</x>',
  );
  assert.equal(
    await format('pretty', '<x><![CDATA[ <x> ]]><!-- nota --></x>', true),
    '<x><![CDATA[ <x> ]]><!-- nota --></x>',
  );
});
