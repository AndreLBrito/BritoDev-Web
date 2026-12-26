import type { Cue } from './editing';

export interface Word {
  word: string;
  start: number;
  end: number;
  conf?: number;
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
type Pair = [number, number];

// Keep only a band around the expected position. Traceback stores one byte per cell.
function anchors(audio: string[], script: string[]): Pair[] {
  const n = audio.length,
    m = script.length;
  const radius = Math.min(m, Math.max(100, Math.floor(4000000 / (n + 1))));
  const width = 2 * radius + 1;
  const left = (i: number) => Math.floor((i * m) / n) - radius;
  const trace = new Uint8Array((n + 1) * width);
  let prev = new Int32Array(width),
    current = new Int32Array(width);
  const missing = 1e8;
  prev.fill(missing);
  for (let j = 0; j <= radius; j++) prev[j + radius] = j;
  for (let i = 1; i <= n; i++) {
    current.fill(missing);
    const offset = left(i),
      delta = offset - left(i - 1);
    for (let j = Math.max(0, offset); j <= Math.min(m, offset + width - 1); j++) {
      const k = j - offset;
      const same = j > 0 && audio[i - 1] === script[j - 1];
      const diagonal = j > 0 ? (prev[k + delta - 1] ?? missing) + (same ? 0 : 2) : missing;
      const skipAudio = (prev[k + delta] ?? missing) + 1;
      const skipScript = (current[k - 1] ?? missing) + 1;
      const best = Math.min(diagonal, skipAudio, skipScript);
      current[k] = best;
      trace[i * width + k] = best === diagonal ? (same ? 1 : 2) : best === skipAudio ? 3 : 4;
    }
    [prev, current] = [current, prev];
  }
  const pairs: Pair[] = [];
  for (let i = n, j = m; i > 0 && j > 0;) {
    const step = trace[i * width + j - left(i)];
    if (!step) return [];
    if (step === 1) pairs.push([i - 1, j - 1]);
    if (step !== 4) i--;
    if (step !== 3) j--;
  }
  return pairs.reverse();
}

function align(words: Word[], source: string) {
  const script = source.trim().split(/\s+/).filter(Boolean);
  const spoken = words.map((w) => normalize(w.word));
  const tokens: string[] = [];
  for (const s of script) {
    if (normalize(s)) tokens.push(s);
    else if (tokens.length) tokens[tokens.length - 1] += ' ' + s;
  }
  const raw = words.map((w) => ({ ...w, review: (w.conf ?? 1) < 0.6 }));
  if (!tokens.length || !words.length) return raw;
  const pairs = anchors(spoken, tokens.map(normalize));
  if (
    pairs.length < Math.min(2, words.length, tokens.length) ||
    pairs.length < 0.3 * Math.min(tokens.length, words.length)
  ) {
    return raw.map((w) => ({ ...w, review: true }));
  }
  const result: typeof raw = [];
  // Replace short mismatches only near matching words. Preserve unmatched speech and long pauses.
  let a = 0,
    b = 0;
  for (const [i, j] of [...pairs, [words.length, tokens.length]]) {
    const gap = raw.slice(a, i),
      length = j - b;
    const edge = a === 0 || i === words.length;
    const close =
      gap.length &&
      gap.length <= 5 &&
      length > 0 &&
      length <= 5 &&
      Math.abs(length - gap.length) <= 2 &&
      (!edge || Math.max(length, gap.length) <= 2);
    const continuous = gap.every((w, k) => !k || w.start - gap[k - 1].end < 0.55);
    if (close && continuous) {
      const start = gap[0].start,
        end = gap[gap.length - 1].end;
      for (let k = 0; k < length; k++) {
        result.push({
          word: tokens[b + k],
          start: k === 0 ? start : start + ((end - start) * k) / length,
          end: k === length - 1 ? end : start + ((end - start) * (k + 1)) / length,
          review: true,
        });
      }
    } else for (const w of gap) result.push({ ...w, review: true });
    if (i < words.length) {
      // Attach short missed phrases to the next anchor without inventing a separate cue.
      const prefix =
        !gap.length &&
        length > 0 &&
        length <= 2 &&
        !/[.!?…]/.test(tokens.slice(b, j).join(' ')) &&
        tokens.slice(b, j).join(' ').length <= 16;
      const start = prefix
        ? Math.max(raw[i - 1]?.end ?? 0, raw[i].start - length * 0.18)
        : raw[i].start;
      result.push({
        ...raw[i],
        start,
        word: prefix ? tokens.slice(b, j + 1).join(' ') : tokens[j],
        review: raw[i].review || (!gap.length && length > 0),
      });
    } else if (length && !gap.length && result.length) result[result.length - 1].review = true;
    a = i + 1;
    b = j + 1;
  }
  return result;
}

export function buildCues(words: Word[], script: string): Cue[] {
  const cues: Cue[] = [];
  let cue: Cue | undefined;
  const aligned = align(words, script);
  for (const [index, w] of aligned.entries()) {
    const next = aligned[index + 1];
    const nearLimit =
      cue &&
      cue.text.length >= 32 &&
      next &&
      cue.text.length + w.word.length + next.word.length + 2 > 49 &&
      !/[.!?…]$/.test(w.word) &&
      next.start - w.end <= 0.6;
    if (
      !cue ||
      nearLimit ||
      w.start - cue.end > 0.6 ||
      w.end - cue.start > 5 ||
      cue.text.length + w.word.length > 48 ||
      /[.!?…]["'»”)]*$/.test(cue.text) ||
      (cue.text.length >= 30 && /[,;:]$/.test(cue.text))
    ) {
      cue = { text: w.word, start: w.start, end: w.end, review: w.review };
      cues.push(cue);
    } else {
      cue.text += ' ' + w.word;
      cue.end = w.end;
      cue.review ||= w.review;
    }
  }
  return cues;
}

// Only raise quiet recordings, leaving headroom and never changing the original samples.
export function speechGain(samples: Int16Array) {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  return peak < 32 ? 1 : Math.max(1, Math.min(8, 24000 / peak));
}
