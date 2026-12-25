import { AudioShortcuts } from './audio-shortcuts';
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
import { draftKey, readDraft } from './audio-draft';
import { stamp, fades, type Range } from './editing';
import { Timeline, lengthOf, sliceClips } from './timeline';
import type copy from './copy.json';

@Component({
  imports: [AudioShortcuts],
  selector: 'app-audio-timeline',
  templateUrl: './audio-timeline.html',
  styleUrls: ['./controls.scss', './audio-timeline.scss'],
  host: { '(document:fullscreenchange)': 'onFull()', '(document:keydown)': 'key($event)' },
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
  pauseSeconds = 1;
  active = -1;
  target = -1;
  private gesture?: { index: number; edge: number; x: number };
  get current() {
    return this.track.clips[this.active];
  }
  get validPause() {
    return this.pauseSeconds >= 0.01 && this.pauseSeconds <= 600;
  }
  position(time: number) {
    this.stop();
    this.active = -1;
    this.cursor.set(Math.min(this.total, Math.max(0, time)));
    this.center();
  }
  insert() {
    if (!this.validPause) return;
    const index = this.track.insertPause(this.cursor(), this.pauseSeconds);
    if (index >= 0) this.updated(index);
  }
  updatePause() {
    if (!this.current?.silence || !this.validPause) return;
    this.track.replaceClip(this.active, { start: 0, end: this.pauseSeconds, silence: true });
    this.updated(this.active);
  }
  duplicate() {
    if (!this.current || this.total + this.current.end - this.current.start > 1800) return;
    this.track.duplicate(this.active);
    this.updated(this.active + 1);
  }
  volume(db: number) {
    if (!this.current || !Number.isFinite(db)) return;
    this.track.replaceClip(this.active, {
      ...this.current,
      volume: Math.max(-60, Math.min(12, db)),
    });
    this.updated(this.active);
  }
  private updated(index: number) {
    this.draw();
    this.select(index);
    this.commitEdit();
  }
  grab(e: PointerEvent, index: number, edge: number) {
    if (e.button !== 0 || this.locked()) return;
    e.stopPropagation();
    this.stop();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.gesture = { index, edge, x: e.clientX };
    this.active = index;
    this.start = lengthOf(this.track.clips.slice(0, index));
    this.end = this.start + (this.current.end - this.current.start);
  }
  slide(e: PointerEvent) {
    const g = this.gesture;
    if (!g) return;
    const view = this.viewport().nativeElement;
    const delta = ((e.clientX - g.x) / view.scrollWidth) * this.total;
    const left = lengthOf(this.track.clips.slice(0, g.index));
    const right = left + (this.current.end - this.current.start);
    if (g.edge) {
      const at = Math.round((g.edge < 0 ? left + delta : right + delta) * 1000) / 1000;
      if (g.edge < 0) this.start = Math.max(left, Math.min(right - 0.01, at));
      else this.end = Math.min(right, Math.max(left + 0.01, at));
      this.cursor.set(g.edge < 0 ? this.start : this.end);
      return;
    }
    const at =
      ((e.clientX - view.getBoundingClientRect().left + view.scrollLeft) / view.scrollWidth) *
      this.total;
    let end = 0;
    const hit = this.track.clips.findIndex((c) => (end += c.end - c.start) > at);
    this.target = hit < 0 ? this.track.clips.length - 1 : hit;
  }
  release(e: PointerEvent) {
    const g = this.gesture;
    if (!g) return;
    this.slide(e);
    const to = this.target;
    this.gesture = undefined;
    this.target = -1;
    if (!g.edge && to !== g.index) {
      this.edit('move', g.index, to - g.index);
      return;
    }
    if (g.edge && Math.abs(e.clientX - g.x) > 2) {
      const left = lengthOf(this.track.clips.slice(0, g.index));
      this.track.replaceClip(g.index, {
        ...this.current,
        start: this.current.start + Math.max(0, this.start - left),
        end: Math.min(this.current.end, this.current.start + this.end - left),
      });
      this.updated(g.index);
    } else this.select(g.index);
  }
  abortGesture() {
    this.gesture = undefined;
    this.target = -1;
    if (this.current) this.select(this.active);
  }

  bars: number[] = [];
  ticks: number[] = [];
  selecting = false;
  private pointer?: {
    id: number;
    at: number;
    x: number;
    select: boolean;
    shift: boolean;
    previous: number;
    moved: boolean;
    resume: boolean;
  };
  clearSelection() {
    this.active = -1;
    this.selecting = false;
    this.start = this.end = 0;
  }
  mark(side: 'start' | 'end') {
    this.active = -1;
    const t = this.cursor();
    if (side === 'start') {
      this.start = t;
      if (this.end <= t) this.end = t;
    } else {
      this.end = t;
      if (this.start > t) this.start = t;
    }
  }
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
  clipboard: Range[] = [];
  markers: number[] = [];
  readonly fadeSides = ['fadeIn', 'fadeOut'] as const;
  snap = false;
  loop = false;
  fullscreen = signal(false);
  canExpand = document.fullscreenEnabled;
  autosave = false;
  existing = false;
  draftStatus = '';
  private storageKey = '';
  get copied() {
    return lengthOf(this.clipboard);
  }
  copy(cut = false) {
    if (!this.selected || (cut && this.whole)) return;
    this.clipboard = sliceClips(this.track.clips, this.start, this.end);
    if (cut) this.edit('remove');
  }
  paste() {
    const at = this.cursor();
    if (!this.track.paste(at, this.clipboard)) return;
    this.stop();
    this.active = -1;
    this.start = at;
    this.end = Math.min(this.total, at + this.copied);
    this.cursor.set(this.end);
    this.draw();
    this.center();
    this.commitEdit();
  }
  marker(at = this.cursor()) {
    const found = this.markers.findIndex((m) => Math.abs(m - at) < 0.001);
    if (found >= 0) this.markers.splice(found, 1);
    else if (this.markers.length < 200) this.markers.push(at);
    this.markers.sort((a, b) => a - b);
    this.saveDraft();
  }
  changeFade(side: 'fadeIn' | 'fadeOut', value: number) {
    if (!this.current || this.current.silence) return;
    const other = side === 'fadeIn' ? 'fadeOut' : 'fadeIn';
    const length = this.current.end - this.current.start;
    const seconds = Math.min(length, Math.max(0, value));
    this.track.replaceClip(this.active, {
      ...this.current,
      [side]: seconds,
      [other]: Math.min(this.current[other] ?? 0, length - seconds),
    });
    this.updated(this.active);
  }
  onFull() {
    this.fullscreen.set(!!document.fullscreenElement);
  }
  async expand() {
    const panel = this.viewport().nativeElement.closest('fieldset');
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await panel?.requestFullscreen();
    } catch {
      this.canExpand = false;
    }
  }
  private commitEdit() {
    this.saveDraft();
    this.changed.emit();
  }
  saveDraft() {
    if (!this.autosave) return;
    try {
      localStorage.setItem(
        this.storageKey,
        JSON.stringify({ clips: this.track.clips, markers: this.markers }),
      );
      this.existing = false;
      this.draftStatus = this.t().saved;
    } catch {
      this.draftStatus = this.t().draftError;
    }
  }
  exportProject() {
    const a = document.createElement('a');
    const snapshot = { source: this.storageKey, clips: this.track.clips, markers: this.markers };
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(snapshot)], { type: 'application/json' }),
    );
    a.download = 'britodev-' + Date.now() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  async importProject(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      if (file.size > 250000) throw Error();
      const raw = await file.text();
      if (JSON.parse(raw).source !== this.storageKey) throw Error();
      this.restore(raw);
    } catch {
      this.draftStatus = this.t().wrongSource;
    }
  }
  toggleSave() {
    this.autosave = !this.autosave;
    if (this.autosave) this.saveDraft();
    else {
      this.existing = true;
      this.draftStatus = '';
    }
  }
  restore(raw?: string) {
    if ((this.track.canUndo || this.markers.length || this.autosave) && !confirm(this.t().discard))
      return;
    try {
      const draft = readDraft(
        raw ?? localStorage.getItem(this.storageKey) ?? '',
        this.samples().length / this.rate,
      );
      this.reset();
      this.track.clips = draft.clips;
      this.markers = draft.markers;
      this.draw();
      this.autosave = !raw;
      this.draftStatus = '';
      this.commitEdit();
    } catch {
      this.draftStatus = this.t().draftError;
    }
  }
  forget() {
    if (!confirm(this.t().discard)) return;
    try {
      localStorage.removeItem(this.storageKey);
      this.autosave = false;
      this.existing = false;
      this.draftStatus = '';
    } catch {
      this.draftStatus = this.t().draftError;
    }
  }
  ngOnInit() {
    this.storageKey = draftKey(this.samples());
    try {
      this.existing = !!localStorage.getItem(this.storageKey);
    } catch {
      this.draftStatus = this.t().draftError;
    }
    this.reset();
  }
  reset() {
    this.markers = [];
    this.loop = false;
    if (this.autosave) {
      this.autosave = false;
      this.existing = true;
      this.draftStatus = '';
    }
    this.clearSelection();
    this.pointer = undefined;
    this.stop();
    this.track = new Timeline(this.samples().length / this.rate);
    this.zoom = 1;
    this.active = -1;
    this.start = this.end = 0;
    this.cursor.set(0);
    this.draw();
  }
  private draw() {
    const data = this.samples();
    const count = 320 * this.zoom;
    this.ticks = Array.from(
      { length: 4 * this.zoom + 1 },
      (_, i) => (i * this.total) / (4 * this.zoom),
    );
    const bars = Array<number>(count).fill(0);
    let offset = 0,
      peak = 1;
    const scale = count / (this.total * this.rate);
    for (const clip of this.track.clips) {
      const from = Math.round(clip.start * this.rate),
        to = Math.round(clip.end * this.rate);
      if (!clip.silence)
        for (let i = from; i < to; i++) {
          const k = Math.min(count - 1, Math.floor((offset + i - from) * scale));
          bars[k] = Math.max(bars[k], Math.abs(data[i]) * 10 ** ((clip.volume ?? 0) / 20));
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
    const time = Math.min(
      this.total,
      Math.max(0, Math.round(((e.clientX - r.left) / r.width) * this.total * 1000) / 1000),
    );
    if (!this.snap || e.altKey) return time;
    let nearest = time,
      distance = (7 * this.total) / r.width;
    const consider = (point: number) => {
      const d = Math.abs(time - point);
      if (d < distance && point <= this.total) {
        nearest = point;
        distance = d;
      }
    };
    let edge = 0;
    consider(edge);
    for (const clip of this.track.clips) {
      edge += clip.end - clip.start;
      consider(edge);
    }
    this.markers.forEach(consider);
    return nearest;
  }
  begin(e: PointerEvent, ruler = false) {
    if (e.button !== 0 || !e.isPrimary || this.locked() || this.pointer || this.gesture) return;
    const at = this.point(e);
    const select = e.shiftKey || (!ruler && this.selecting);
    this.pointer = {
      id: e.pointerId,
      at,
      x: e.clientX,
      select,
      shift: e.shiftKey,
      previous: this.cursor(),
      moved: false,
      resume: !select && this.playing(),
    };
    this.stop();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.active = -1;
    this.drag(e);
  }
  drag(e: PointerEvent) {
    const p = this.pointer;
    if (!p || p.id !== e.pointerId) return;
    if (Math.abs(e.clientX - p.x) > 3) p.moved = true;
    const at = p.moved ? this.point(e) : p.at;
    this.cursor.set(at);
    if (p.select) {
      const anchor = p.shift && !p.moved ? p.previous : p.at;
      this.start = Math.min(anchor, at);
      this.end = Math.max(anchor, at);
    }
  }
  finish(e: PointerEvent) {
    const p = this.pointer;
    if (!p || p.id !== e.pointerId) return;
    this.drag(e);
    this.pointer = undefined;
    if (p.resume && this.cursor() < this.total) this.play(this.cursor(), this.total);
  }
  cancelDrag() {
    this.pointer = undefined;
  }
  select(i: number) {
    this.stop();
    this.active = i;
    if (this.current.silence)
      this.pauseSeconds = Number((this.current.end - this.current.start).toFixed(3));
    this.start = lengthOf(this.track.clips.slice(0, i));
    this.end = this.start + (this.track.clips[i].end - this.track.clips[i].start);
    this.cursor.set(this.start);
    this.center();
  }
  setPoint(side: 'start' | 'end', value: number) {
    this.stop();
    this.active = -1;
    this[side] = Math.min(this.total, Math.max(0, value));
    this.cursor.set(this[side]);
    this.center();
  }
  edit(action: 'split' | 'keep' | 'remove' | 'undo' | 'redo' | 'move', index = 0, by = 0) {
    this.stop();
    this.active = -1;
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
    this.commitEdit();
  }
  private locked() {
    return !!this.viewport().nativeElement.closest('fieldset:disabled');
  }
  key(e: KeyboardEvent) {
    if (
      this.gesture ||
      this.pointer ||
      (e.repeat && !['ArrowLeft', 'ArrowRight'].includes(e.key)) ||
      this.locked() ||
      !(e.target instanceof HTMLElement) ||
      e.target.closest('input,select,textarea,audio,video,dialog,[contenteditable]') ||
      (e.code === 'Space' && e.target.closest('button,a'))
    )
      return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && ['KeyC', 'KeyX', 'KeyV'].includes(e.code)) {
      if (e.code === 'KeyV') {
        if (!this.clipboard.length) return;
        this.paste();
      } else {
        if (!this.selected || window.getSelection()?.toString()) return;
        this.copy(e.code === 'KeyX');
      }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')
      this.edit(e.shiftKey ? 'redo' : 'undo');
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (e.key === 'Escape') this.clearSelection();
    else if (e.code === 'KeyI') this.mark('start');
    else if (e.code === 'KeyO') this.mark('end');
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      this.position(this.cursor() + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.01));
    else if (e.code === 'Space') this.toggle();
    else if (e.key === 'Delete' && this.selected && !this.whole) this.edit('remove');
    else if (e.code === 'KeyM') this.marker();
    else if (e.code === 'KeyS') this.edit('split');
    else return;
    e.preventDefault();
  }
  toggle() {
    if (this.playing()) this.stop();
    else if (this.loop && this.selected) this.play(this.start, this.end);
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
    let offset = 0;
    for (const original of this.track.clips) {
      const next = offset + original.end - original.start;
      const skip = Math.max(0, from - offset);
      const duration = Math.min(next, to) - Math.max(offset, from);
      offset = next;
      if (duration <= 0) continue;
      const c = {
        ...original,
        start: original.start + skip,
        end: original.start + skip + duration,
      };
      if (c.silence) {
        when += c.end - c.start;
        continue;
      }
      const node = ctx.createBufferSource();
      node.buffer = this.audio;
      const gain = ctx.createGain();
      const level = 10 ** ((c.volume ?? 0) / 20);
      const { enter, exit } = fades(original);
      const length = original.end - original.start;
      const amplitude = (t: number) =>
        level * Math.max(0, Math.min(1, enter ? t / enter : 1, exit ? (length - t) / exit : 1));
      gain.gain.setValueAtTime(amplitude(skip), when);
      for (const t of [enter, length - exit, skip + duration]) {
        if (t > skip && t <= skip + duration)
          gain.gain.linearRampToValueAtTime(amplitude(t), when + t - skip);
      }
      node.connect(gain);
      gain.connect(ctx.destination);
      node.start(when, c.start, c.end - c.start);
      this.nodes.push(node);
      when += c.end - c.start;
    }
    this.playing.set(true);
    const update = () => {
      const at = from + Math.max(0, ctx.currentTime - start);
      this.cursor.set(Math.min(to, at));
      if (at >= to) {
        if (this.loop && this.selected && from === this.start && to === this.end) {
          this.play(from, to);
          return;
        }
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
