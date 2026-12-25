// Single-thread FFmpeg runs only in this disposable worker.
importScripts('/voice/media/core.js');
let core;
async function engine() {
  const response = await fetch('/voice/media/core.bin');
  if (!response.ok) throw Error();
  const wasmBinary = await new Response(
    response.body.pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer();
  return createFFmpegCore({ wasmBinary });
}
self.onmessage = async ({ data: { file, args, output, duration } }) => {
  try {
    core ??= await engine();
    const input = 'input';
    if (file) core.FS.writeFile(input, new Uint8Array(await file.arrayBuffer()));
    let last = -1;
    core.setProgress(({ time }) => {
      const value = Math.floor(time / 10000 / duration);
      if (value > last && value < 100) {
        last = value;
        postMessage({ progress: value });
      }
    });
    core.setLogger(() => {});
    core.reset();
    const code = core.exec('-hide_banner', '-i', input, ...args, '-fs', '250000000', output);
    // MediaRecorder can produce a silent WebM without duration metadata.
    if (code !== 0 && output === 'samples.pcm') {
      core.reset();
      let seconds = 0;
      core.setProgress(({ time }) => {
        if (time > 0) seconds = Math.max(seconds, time / 1e6);
      });
      core.setLogger(({ message }) => {
        const match = message.match(/time=(\d+):(\d+):([\d.]+)/);
        if (match) seconds = Math.max(seconds, +match[1] * 3600 + +match[2] * 60 + +match[3]);
      });
      if (core.exec('-i', input, '-an', '-c:v', 'copy', '-f', 'null', '-') === 0 && seconds > 0) {
        postMessage({ videoDuration: seconds });
        return;
      }
    }
    if (code !== 0) throw Error();
    const bytes = core.FS.readFile(output);
    core.FS.unlink(output);
    if (bytes.length >= 250000000 || !bytes.length) throw Error();
    postMessage({ bytes }, [bytes.buffer]);
  } catch {
    postMessage({ failed: true });
  }
};
