import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = resolve(root, 'extensions/schizosync');
const target = resolve(root, 'dist/extensions');
const base = JSON.parse(await readFile(resolve(source, 'manifest.json'), 'utf8'));
const files = ['core.js', 'background.js', 'panel.js', 'options.html', 'options.css', 'options.js'];
const variants = {
  chrome: { background: { service_worker: 'chrome-worker.js' } },
  firefox: {
    background: { scripts: ['core.js', 'background.js'] },
    browser_specific_settings: {
      gecko: {
        id: 'schizosync@britodev.com.br',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['authenticationInfo', 'browsingActivity'] },
      },
    },
  },
};

for (const [browser, config] of Object.entries(variants)) {
  const destination = resolve(target, browser);
  const bundled = browser === 'chrome' ? [...files, 'chrome-worker.js'] : files;
  await mkdir(destination, { recursive: true });
  await Promise.all([
    ...bundled.map((file) => copyFile(resolve(source, file), resolve(destination, file))),
    copyFile(resolve(root, 'public/icons/schizosync.png'), resolve(destination, 'icon.png')),
    writeFile(
      resolve(destination, 'manifest.json'),
      JSON.stringify({ ...base, ...config }, null, 2) + '\n',
    ),
  ]);
  const archive = resolve(target, `schizosync-${browser}-${base.version}.zip`);
  await rm(archive, { force: true });
  execFileSync('zip', ['-q', '-X', archive, 'manifest.json', 'icon.png', ...bundled], {
    cwd: destination,
  });
  console.log(archive);
}
