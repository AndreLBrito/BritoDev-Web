import { speechGain, type Word } from './alignment';
export function transcribe(
  samples: Int16Array,
  model: string,
  progress: (n: number, loading: boolean) => void,
  done: (c: Word[]) => void,
  fail: () => void,
) {
  const worker = new Worker('/voice/recognition.js?model=' + model);
  const words: Word[] = [];
  const gain = speechGain(samples);
  let offset = 0,
    final = false;
  const recognizerId = '1',
    sampleRate = 16000;
  function next() {
    if (offset >= samples.length) {
      final = true;
      worker.postMessage({ action: 'retrieveFinalResult', recognizerId });
      return;
    }
    const data = Float32Array.from(samples.subarray(offset, offset + 8000), (s) => s * gain);
    offset += data.length;
    worker.postMessage({ action: 'audioChunk', recognizerId, sampleRate, data }, [data.buffer]);
    progress(Math.floor((offset * 100) / samples.length), false);
  }
  worker.onerror = fail;
  worker.onmessage = ({ data }) => {
    if (!data) return;
    if (data.event === 'error') return fail();
    if (data.event === 'progress') return progress(data.percent, true);
    if (data.event === 'load') {
      if (!data.result) return fail();
      worker.postMessage({ action: 'create', sampleRate, recognizerId });
      worker.postMessage({ action: 'set', key: 'words', value: true, recognizerId });
      next();
    } else if (data.event === 'result' || data.event === 'partialresult') {
      if (data.event === 'result') {
        for (const w of (data.result.result ?? []) as Word[]) {
          const start = Math.max(w.start, words.at(-1)?.end ?? 0);
          if (w.word.trim() && w.end > start) words.push({ ...w, start });
        }
      }
      if (final) done(words);
      else next();
    }
  };
  worker.postMessage({ action: 'set', key: 'logLevel', value: -1 });
  worker.postMessage({ action: 'load', modelUrl: '/voice/' + model + '.tar.gz' });
  return worker;
}
