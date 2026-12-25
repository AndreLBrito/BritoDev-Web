import type { Cue } from './editing';
interface Word {
  word: string;
  start: number;
  end: number;
}
export function transcribe(
  samples: Int16Array,
  model: string,
  progress: (n: number, loading: boolean) => void,
  done: (c: Cue[]) => void,
  fail: () => void,
) {
  const worker = new Worker('/voice/recognition.js?model=' + model);
  const cues: Cue[] = [];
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
    const data = Float32Array.from(samples.subarray(offset, offset + 8000));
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
        let cue: Cue | undefined;
        for (const w of (data.result.result ?? []) as Word[]) {
          if (
            !cue ||
            w.start - cue.end > 0.6 ||
            w.end - cue.start > 5 ||
            cue.text.length + w.word.length > 48
          ) {
            cue = { text: w.word, start: w.start, end: w.end };
            cues.push(cue);
          } else {
            cue.text += ' ' + w.word;
            cue.end = w.end;
          }
        }
      }
      if (final) done(cues);
      else next();
    }
  };
  worker.postMessage({ action: 'set', key: 'logLevel', value: -1 });
  worker.postMessage({ action: 'load', modelUrl: '/voice/' + model + '.tar.gz' });
  return worker;
}
