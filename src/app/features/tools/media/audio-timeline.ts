import {
  Component,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
  OnInit,
  OnDestroy,
} from '@angular/core';
import { stamp } from './editing';
import { Timeline, lengthOf, sliceClips } from './timeline';
import type copy from './copy.json';

@Component({
  selector: 'app-audio-timeline',
  templateUrl: './audio-timeline.html',
  styleUrls: ['./controls.scss', './audio-timeline.scss'],
  host: { '(document:keydown)': 'key($event)' },
})
export class AudioTimeline implements OnInit, OnDestroy {
  readonly t = input.required<typeof copy.en>();
  readonly samples = input.required<Int16Array>();
  readonly changed = output<void>();
  readonly viewport = viewChild.required<ElementRef<HTMLDivElement>>('viewport');
  readonly playing = signal(false);
  readonly cursor = signal(0);
  readonly stamp = stamp;
  track!: Timeline;
  start = 0;
  end = 0;
  zoom = 1;
  bars: number[] = [];
  private anchor?: number;
  private ctx?: AudioContext;
  private audio?: AudioBuffer;
  private nodes: AudioBufferSourceNode[] = [];
  private frame = 0;
  private rate = 16000;
  get total() {
    return this.track.duration;
  }
  get selected() {
    return this.end - this.start >= 0.001 && this.end <= this.total + 0.000001 && this.start >= 0;
  }
  get whole() {
    return this.start === 0 && this.end >= this.total - 0.000001;
  }
  ngOnInit() {
    this.reset();
  }
  reset() {
    this.stop();
    this.track = new Timeline(this.samples().length / this.rate);
    this.zoom = 1;
    this.start = this.end = 0;
    this.cursor.set(0);
    this.draw();
  }
  private draw() {
    const data = this.samples();
    const count = 320 * this.zoom;
    const bars = Array<number>(count).fill(0);
    let offset = 0,
      peak = 1;
    const scale = count / (this.total * this.rate);
    for (const clip of this.track.clips) {
      const from = Math.round(clip.start * this.rate),
        to = Math.round(clip.end * this.rate);
      for (let i = from; i < to; i++) {
        const k = Math.min(count - 1, Math.floor((offset + i - from) * scale));
        bars[k] = Math.max(bars[k], Math.abs(data[i]));
        peak = Math.max(peak, bars[k]);
      }
      offset += to - from;
    }
    this.bars = bars.map((n) => Math.max(2, Math.sqrt(n / peak) * 94));
  }
  magnify(by: number) {
    this.zoom *= by;
    this.draw();
    requestAnimationFrame(() => this.center());
  }
  private center() {
    const v = this.viewport()?.nativeElement;
    if (v) v.scrollLeft = v.clientWidth * ((this.zoom * this.cursor()) / this.total - 0.5);
  }
  private point(e: PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.min(
      this.total,
      Math.max(0, Math.round(((e.clientX - r.left) / r.width) * this.total * 1000) / 1000),
    );
  }
  begin(e: PointerEvent) {
    if (e.button !== 0 || this.locked()) return;
    this.stop();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.anchor = this.start = this.end = this.point(e);
    this.cursor.set(this.start);
  }
  drag(e: PointerEvent) {
    if (this.anchor === undefined) return;
    const at = this.point(e);
    this.start = Math.min(this.anchor, at);
    this.end = Math.max(this.anchor, at);
    this.cursor.set(at);
  }
  finish(e: PointerEvent) {
    this.drag(e);
    this.anchor = undefined;
    if (this.selected) this.cursor.set(this.start);
  }
  cancelDrag() {
    this.anchor = undefined;
  }
  select(i: number) {
    this.stop();
    this.start = lengthOf(this.track.clips.slice(0, i));
    this.end = this.start + (this.track.clips[i].end - this.track.clips[i].start);
    this.cursor.set(this.start);
    this.center();
  }
  setPoint(side: 'start' | 'end', value: number) {
    this.stop();
    this[side] = Math.min(this.total, Math.max(0, value));
    this.cursor.set(this[side]);
    this.center();
  }
  edit(action: 'split' | 'keep' | 'remove' | 'undo' | 'redo' | 'move', index = 0, by = 0) {
    this.stop();
    const at = action === 'remove' ? this.start : this.cursor();
    if (action === 'split') this.track.split(at);
    else if (action === 'undo' || action === 'redo') this.track[action]();
    else if (action === 'move') this.track.move(index, by);
    else this.track.trim(this.start, this.end, action === 'keep');
    this.start = this.end = 0;
    this.cursor.set(action === 'keep' ? 0 : Math.min(at, this.total));
    if (action === 'move') this.select(index + by);
    this.draw();
    this.center();
    this.changed.emit();
  }
  private locked() {
    return !!this.viewport().nativeElement.closest('fieldset:disabled');
  }
  key(e: KeyboardEvent) {
    if (
      e.repeat ||
      this.locked() ||
      !(e.target instanceof HTMLElement) ||
      e.target.closest('input,select,textarea,audio,video,dialog,[contenteditable]') ||
      (e.code === 'Space' && e.target.closest('button,a'))
    )
      return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')
      this.edit(e.shiftKey ? 'redo' : 'undo');
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (e.code === 'Space') this.toggle();
    else if (e.key === 'Delete' && this.selected && !this.whole) this.edit('remove');
    else if (e.code === 'KeyS') this.edit('split');
    else return;
    e.preventDefault();
  }
  toggle() {
    if (this.playing()) this.stop();
    else this.play(this.cursor() >= this.total ? 0 : this.cursor(), this.total);
  }
  play(from: number, to: number) {
    this.stop();
    const ctx = (this.ctx ??= new AudioContext());
    void ctx.resume();
    if (!this.audio) {
      const data = this.samples();
      this.audio = ctx.createBuffer(1, data.length, this.rate);
      const channel = this.audio.getChannelData(0);
      for (let i = 0; i < data.length; i++) channel[i] = data[i] / 32768;
    }
    const start = ctx.currentTime + 0.04;
    let when = start;
    for (const c of sliceClips(this.track.clips, from, to)) {
      const node = ctx.createBufferSource();
      node.buffer = this.audio;
      node.connect(ctx.destination);
      node.start(when, c.start, c.end - c.start);
      this.nodes.push(node);
      when += c.end - c.start;
    }
    this.playing.set(true);
    const update = () => {
      const at = from + Math.max(0, ctx.currentTime - start);
      this.cursor.set(Math.min(to, at));
      if (at >= to) {
        this.stop();
        return;
      }
      const v = this.viewport().nativeElement;
      const x = (at / this.total) * v.scrollWidth;
      if (x > v.scrollLeft + v.clientWidth || x < v.scrollLeft) this.center();
      this.frame = requestAnimationFrame(update);
    };
    update();
  }
  stop() {
    cancelAnimationFrame(this.frame);
    for (const n of this.nodes) {
      n.stop();
      n.disconnect();
    }
    this.nodes = [];
    this.playing.set(false);
  }
  ngOnDestroy() {
    this.stop();
    void this.ctx?.close();
  }
}
