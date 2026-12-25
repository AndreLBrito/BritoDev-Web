import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
const output = '.angular/voice/assets/media/';
const src = 'node_modules/@ffmpeg/core/dist/umd/ffmpeg-core';
await mkdir(output, { recursive: true });
await copyFile(src + '.js', output + 'core.js');
await writeFile(output + 'core.bin', gzipSync(await readFile(src + '.wasm')));
