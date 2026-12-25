import type { Range } from './editing';
import { lengthOf } from './timeline';

export interface Draft {
  clips: Range[];
  markers: number[];
}

// Identify a reopened source without persisting the file, its name or the samples.
export function draftKey(samples: Int16Array) {
  let hash = 2166136261;
  for (let i = 0; i < samples.length; i += Math.max(1, Math.floor(samples.length / 8192)))
    hash = Math.imul(hash ^ samples[i], 16777619);
  return 'britodev-audio-v1-' + samples.length + '-' + (hash >>> 0);
}
export function readDraft(raw: string, duration: number): Draft {
  if (raw.length > 250000) throw Error();
  const d = JSON.parse(raw);
  const valid = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;
  if (
    !Array.isArray(d.clips) ||
    !d.clips.length ||
    d.clips.length > 600 ||
    !Array.isArray(d.markers) ||
    d.markers.length > 200
  )
    throw Error();
  const clips: Range[] = d.clips.map((c: Range) => {
    if (
      !valid(c.start, 0, 1800) ||
      !valid(c.end, c.start + 0.000001, c.silence === true ? 1800 : duration + 0.000001) ||
      !valid(c.volume ?? 0, -60, 12) ||
      !valid(c.fadeIn ?? 0, 0, 1800) ||
      !valid(c.fadeOut ?? 0, 0, 1800)
    )
      throw Error();
    return {
      start: c.start,
      end: c.end,
      silence: c.silence === true,
      volume: c.volume ?? 0,
      fadeIn: c.fadeIn ?? 0,
      fadeOut: c.fadeOut ?? 0,
    };
  });
  if (lengthOf(clips) > 1800.000001 || !d.markers.every((n: number) => valid(n, 0, 1800)))
    throw Error();
  return { clips, markers: d.markers };
}
