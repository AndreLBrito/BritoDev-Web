export function timeAt(e: PointerEvent, duration: number) {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return Math.min(
    duration,
    Math.max(0, Math.round(((e.clientX - rect.left) / rect.width) * duration * 1000) / 1000),
  );
}

export class TimelinePointer {
  readonly id: number;
  readonly resume: boolean;
  private readonly x: number;
  private readonly shift: boolean;
  private moved = false;
  constructor(
    e: PointerEvent,
    private at: number,
    private previous: number,
    private select: boolean,
    playing: boolean,
  ) {
    this.id = e.pointerId;
    this.x = e.clientX;
    this.shift = e.shiftKey;
    this.resume = !select && playing;
    (e.currentTarget as HTMLElement).setPointerCapture(this.id);
  }
  update(e: PointerEvent, position: number) {
    if (Math.abs(e.clientX - this.x) > 3) this.moved = true;
    const at = this.moved ? position : this.at;
    const anchor = this.shift && !this.moved ? this.previous : this.at;
    return {
      at,
      range: this.select ? { start: Math.min(anchor, at), end: Math.max(anchor, at) } : null,
    };
  }
}
