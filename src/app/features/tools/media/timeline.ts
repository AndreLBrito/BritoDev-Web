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
    if (end - start > 1e-6) result.push({ start, end });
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
