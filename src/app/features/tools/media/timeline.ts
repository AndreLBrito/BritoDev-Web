import type { Range } from './editing';

export function lengthOf(clips: Range[]) {
  return clips.reduce((total, c) => total + (c.end - c.start), 0);
}

// Map an interval on the assembled track back to the original file.
export function sliceClips(clips: Range[], from: number, to: number) {
  const result: Range[] = [];
  let offset = 0;
  for (const c of clips) {
    const next = offset + (c.end - c.start);
    const start = from <= offset ? c.start : c.start + from - offset;
    const end = to >= next ? c.end : c.start + to - offset;
    if (end - start > 1e-6) result.push({ ...c, start, end });
    offset = next;
  }
  return result;
}

export class Timeline {
  clips: Range[];
  private previous: Range[][] = [];
  private future: Range[][] = [];
  constructor(duration: number) {
    this.clips = [{ start: 0, end: duration }];
  }
  get duration() {
    return lengthOf(this.clips);
  }
  get canUndo() {
    return this.previous.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  private commit(next: Range[]) {
    if (!next.length) return;
    this.previous.push(this.clips);
    if (this.previous.length > 100) this.previous.shift();
    this.future = [];
    this.clips = next;
  }
  insertPause(at: number, seconds: number) {
    if (
      !Number.isFinite(at) ||
      at < 0 ||
      at > this.duration ||
      !Number.isFinite(seconds) ||
      seconds < 0.01 ||
      seconds > 600
    )
      return -1;
    const before = sliceClips(this.clips, 0, at);
    this.commit([
      ...before,
      { start: 0, end: seconds, silence: true },
      ...sliceClips(this.clips, at, this.duration),
    ]);
    return before.length;
  }
  replaceClip(index: number, clip: Range) {
    if (
      !this.clips[index] ||
      !(clip.start >= 0 && clip.end - clip.start >= 0.001 && Number.isFinite(clip.end))
    )
      return;
    const next = this.clips.slice();
    next[index] = clip;
    this.commit(next);
  }
  duplicate(index: number) {
    const c = this.clips[index];
    if (!c) return;
    const next = this.clips.slice();
    next.splice(index + 1, 0, { ...c });
    this.commit(next);
  }
  paste(at: number, clips: Range[]) {
    if (!clips.length || at < 0 || at > this.duration || this.duration + lengthOf(clips) > 1800)
      return false;
    const next = [
      ...sliceClips(this.clips, 0, at),
      ...clips,
      ...sliceClips(this.clips, at, this.duration),
    ];
    if (next.length > 600) return false;
    this.commit(next);
    return true;
  }
  split(at: number) {
    if (at <= 0 || at >= this.duration) return;
    const parts = [...sliceClips(this.clips, 0, at), ...sliceClips(this.clips, at, this.duration)];
    if (parts.length > this.clips.length) this.commit(parts);
  }
  trim(start: number, end: number, keep: boolean) {
    if (start < 0 || end > this.duration + 1e-6 || end <= start) return;
    this.commit(
      keep
        ? sliceClips(this.clips, start, end)
        : [...sliceClips(this.clips, 0, start), ...sliceClips(this.clips, end, this.duration)],
    );
  }
  move(index: number, by: number) {
    if (!this.clips[index] || !this.clips[index + by]) return;
    const next = this.clips.slice();
    next.splice(index + by, 0, ...next.splice(index, 1));
    this.commit(next);
  }
  undo() {
    const last = this.previous.pop();
    if (last) {
      this.future.push(this.clips);
      this.clips = last;
    }
  }
  redo() {
    const next = this.future.pop();
    if (next) {
      this.previous.push(this.clips);
      this.clips = next;
    }
  }
}
