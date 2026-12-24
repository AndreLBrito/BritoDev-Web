import factory from '@jsquash/avif/codec/enc/avif_enc.js';
import { defaultOptions } from '@jsquash/avif/meta.js';
addEventListener('message', async ({ data }) => {
  try {
    const encoder = await factory({ locateFile: () => '/codecs/avif_enc.wasm' });
    const bytes = encoder.encode(new Uint8Array(data.buffer), data.width, data.height, {
      ...defaultOptions,
      quality: data.quality,
      speed: 8,
    });
    postMessage(bytes ? new Blob([new Uint8Array(bytes)], { type: 'image/avif' }) : null);
  } catch {
    postMessage(null);
  }
});
