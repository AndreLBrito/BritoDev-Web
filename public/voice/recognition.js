// Only this worker sees the virtual archive. Vosk persists its extracted files in IndexedDB.
const model = new URL(self.location.href).searchParams.get('model');
if (!/^[a-z-]+\d+\.\d+$/.test(model)) throw Error('Modelo inválido');
self.voiceStore = model === 'pt-0.3' ? '/vosk' : '/vosk-' + model;
const originalFetch = self.fetch.bind(self);
const archiveUrl = new URL(model + '.tar.gz', self.location.href).href;
self.fetch = async (input, options) => {
  if (input !== archiveUrl) return originalFetch(input, options);
  const manifest = await originalFetch(model + '.json', { cache: 'no-cache' });
  if (!manifest.ok) throw Error('Modelo indisponível');
  const parts = await manifest.json();
  const total = parts.reduce((sum, part) => sum + part.size, 0);
  let received = 0;
  const stream = new ReadableStream({
    async start(controller) {
      for (const part of parts) {
        const response = await originalFetch(part.file);
        if (!response.ok) throw Error('Falha ao baixar modelo');
        const reader = response.body.getReader();
        const before = received;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          controller.enqueue(value);
          self.postMessage({ event: 'progress', percent: Math.floor((received * 100) / total) });
        }
        if (received - before !== part.size) throw Error('Download incompleto');
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { 'Content-Length': String(total) } });
};
self.importScripts('engine.js');
