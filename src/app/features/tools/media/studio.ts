import { buildCues, type Word } from './alignment';
import { TimelinePointer, timeAt } from './timeline-pointer';
import { AudioShortcuts } from './audio-shortcuts';
import { AudioTimeline } from './audio-timeline';
import {
  Component,
  computed,
  afterNextRender,
  Injector,
  OnDestroy,
  inject,
  signal,
  ElementRef,
  viewChild,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import pages from '../../../shared/i18n/media-pages.json';
import { LanguageService, SupportedLanguage } from '../../../shared/i18n/language.service';
import models from '../teleprompter/models.json';
import { Recorder } from './recorder';
import { transcribe } from './transcribe';
import {
  Cue,
  audio,
  video,
  types,
  command,
  captionIssue,
  captions,
  selection,
  audible,
  stamp,
} from './editing';
import copy from './copy.json';

const maxBytes = 150000000;
@Component({
  selector: 'app-studio',
  host: { '(document:keydown)': 'key($event)' },
  imports: [Recorder, AudioTimeline, AudioShortcuts],
  templateUrl: './studio.html',
  styleUrls: ['./controls.scss', './studio.scss'],
})
export class Studio implements OnDestroy {
  private route = inject(ActivatedRoute).snapshot.data;
  readonly i18n = inject(LanguageService);
  readonly lang = this.route['language'] as SupportedLanguage;
  readonly page = this.route['page'] as keyof typeof pages;
  readonly t = copy[this.lang];
  readonly info = pages[this.page][this.lang];
  readonly links = Object.values(pages)
    .map((g) => g[this.lang])
    .filter((p) => p.path !== this.info.path);
  readonly screen = this.page === 'screen';
  readonly voice = ['record', 'audio', 'trimAudio', 'silence'].includes(this.page);
  readonly subtitles = this.page === 'subtitles';
  readonly formats =
    this.voice || this.page === 'convertAudio' || this.page === 'extract'
      ? audio
      : [...video, ...audio, 'gif'];
  readonly Math = Math;
  readonly soundFormat = (f: string) => audio.includes(f);
  readonly stamp = stamp;
  readonly languages = Object.keys(models) as SupportedLanguage[];
  readonly player = viewChild<ElementRef<HTMLMediaElement>>('player');
  readonly busy = signal('');
  readonly progress = signal(-1);
  readonly error = signal('');
  readonly result = signal('');
  readonly size = signal('');
  readonly cues = signal<Cue[]>([]);
  readonly newestFirst = computed(() => [...this.cues()].reverse());
  readonly peaks = signal<number[]>([]);
  readonly recording = signal(false);
  readonly ready = signal(false);
  private worker?: Worker;
  private speech?: Worker;
  samples?: Int16Array;
  readonly timeline = viewChild(AudioTimeline);
  private until = 0;
  private loaded = false;
  file?: File;
  url = '';
  recorded = false;
  isVideo = false;
  duration = 0;
  start = 0;
  end = 0;
  remove = false;
  silence = false;
  level = -40;
  gap = 0.6;
  normalize = false;
  gain = 0;
  format = this.defaultFormat();
  width = 480;
  fps = 12;
  language = this.lang;
  previewError = false;
  constructor() {
    this.i18n.setLanguage(this.lang);
    this.i18n.setPage(this.page);
  }
  private defaultFormat() {
    return this.page === 'gif' ? 'gif' : this.formats[0];
  }
  get outputName() {
    return this.file!.name.replace(/\.[^.]*$/, '') + '-britodev.' + this.format;
  }
  get sound() {
    return audio.includes(this.format);
  }
  get canEdit() {
    return !!this.samples;
  }
  get base() {
    return this.file?.name.replace(/\.[^.]*$/, '') || 'britodev';
  }
  open(file?: File, recorded = false) {
    if (!file) return;
    this.clear();
    this.file = file;
    this.recorded = recorded;
    this.isVideo = file.type.startsWith('video/') || /\.(mp4|mkv|mov|avi|m4v)$/i.test(file.name);
    this.url = URL.createObjectURL(file);
    if (file.size > maxBytes) {
      this.error.set(this.t.large);
      return;
    }
    if (this.screen) {
      // MediaRecorder writes a live stream. Rebuild the index without re-encoding.
      this.run(['-map', '0', '-c', 'copy'], file.name, (bytes) => {
        this.cancel();
        URL.revokeObjectURL(this.url);
        this.file = new File([bytes], file.name, { type: file.type });
        this.url = URL.createObjectURL(this.file);
      });
      return;
    }
    this.analyze();
  }
  analyze() {
    this.run(
      ['-vn', '-t', '1801', '-ac', '1', '-ar', '16000', '-f', 's16le'],
      'samples.pcm',
      (bytes) => {
        const pcm = (this.samples = new Int16Array(bytes.buffer));
        this.duration = Math.max(this.isVideo ? this.duration : 0, pcm.length / 16000);
        if (this.duration > 1800) {
          this.error.set(this.t.large);
          this.samples = undefined;
          this.cancel();
          return;
        }
        const step = Math.max(1, Math.ceil(pcm.length / 200));
        const heights: number[] = [];
        for (let i = 0; i < pcm.length; i += step) {
          let peak = 0;
          for (let j = i; j < Math.min(pcm.length, i + step); j++)
            peak = Math.max(peak, Math.abs(pcm[j]));
          heights.push(peak);
        }
        const peak = Math.max(1, ...heights);
        this.peaks.set(heights.map((h) => Math.max(3, Math.sqrt(h / peak) * 95)));
        this.reset();
        this.ready.set(true);
      },
      true,
    );
  }
  metadata(player: HTMLMediaElement) {
    if (Number.isFinite(player.duration) && !this.samples) {
      this.duration = player.duration;
      if (this.error() === this.t.audioOnly && this.isVideo && !this.subtitles) {
        this.videoOnly();
      }
    }
  }
  private videoOnly() {
    if (this.duration > 1800) {
      this.error.set(this.t.large);
      return;
    }
    this.reset();
    this.error.set(this.t.audioOnly);
    this.ready.set(true);
  }
  private run(
    args: string[],
    output: string,
    done: (bytes: Uint8Array<ArrayBuffer>) => void,
    analysis = false,
  ) {
    this.player()?.nativeElement.pause();
    this.busy.set(this.screen ? this.t.indexing : analysis ? this.t.loading : this.t.export);
    this.error.set('');
    this.progress.set(-1);
    const worker = (this.worker ??= new Worker('/media-engine.js'));
    const fail = () => {
      if (this.worker !== worker) return;
      this.cancel();
      if (analysis && this.isVideo && !this.subtitles && this.duration > 0) this.videoOnly();
      else
        this.error.set(
          this.screen
            ? this.t.indexError
            : analysis && this.isVideo
              ? this.t.audioOnly
              : this.t.error,
        );
    };
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (worker !== this.worker) return;
      if (data.videoDuration) {
        if (!this.isVideo || this.subtitles) return fail();
        this.duration = data.videoDuration;
        this.cancel();
        this.videoOnly();
        return;
      }
      if (data.failed) return fail();
      if (data.progress !== undefined) {
        this.progress.set(data.progress);
        return;
      }
      this.busy.set('');
      this.loaded = true;
      done(data.bytes);
    };
    worker.postMessage({
      file: this.loaded ? undefined : this.file,
      args,
      output,
      duration: this.duration,
    });
  }
  reset() {
    this.timeline()?.reset();
    this.selecting = false;
    this.start = 0;
    this.end = this.duration;
    this.remove = false;
    this.silence = this.page === 'silence';
    this.level = -40;
    this.gap = 0.6;
    this.normalize = false;
    this.gain = 0;
    this.format = this.isVideo ? this.defaultFormat() : audio[0];
    if (this.format === 'gif') this.end = Math.min(5, this.duration);
    this.width = 480;
    this.fps = 12;
    this.invalidate();
  }
  invalidate() {
    URL.revokeObjectURL(this.result());
    this.result.set('');
    this.error.set('');
  }
  setFormat(format: string) {
    this.format = format;
    if (format === 'gif' && this.end - this.start > 20) {
      this.end = Math.min(this.duration, this.start + 5);
      this.remove = false;
    }
    this.invalidate();
  }
  playhead = 0;
  selecting = false;
  private pointer?: TimelinePointer;
  begin(e: PointerEvent, ruler = false) {
    if (this.busy() || e.button !== 0 || !e.isPrimary || this.pointer) return;
    const player = this.player()?.nativeElement;
    if (!player) return;
    this.pointer = new TimelinePointer(
      e,
      timeAt(e, this.duration),
      player.currentTime,
      e.shiftKey || (!ruler && this.selecting),
      !player.paused,
    );
    player.pause();
    this.drag(e);
  }
  drag(e: PointerEvent) {
    if (!this.pointer || this.pointer.id !== e.pointerId) return;
    const { at, range } = this.pointer.update(e, timeAt(e, this.duration));
    if (range) {
      this.start = range.start;
      this.end = range.end;
      this.invalidate();
    }
    this.seek(at);
  }
  finish(e: PointerEvent) {
    if (!this.pointer || this.pointer.id !== e.pointerId) return;
    if (e.type === 'pointerup') this.drag(e);
    const resume = this.pointer.resume;
    this.pointer = undefined;
    if (resume && this.playhead < this.duration)
      void this.player()
        ?.nativeElement.play()
        .catch(() => this.error.set(this.t.preview));
  }
  clearSelection() {
    this.selecting = false;
    this.start = 0;
    this.end = this.duration;
    this.remove = false;
    this.invalidate();
  }
  key(e: KeyboardEvent) {
    const player = this.player()?.nativeElement;
    if (
      !player ||
      !this.ready() ||
      this.voice ||
      this.subtitles ||
      this.busy() ||
      this.pointer ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      !(e.target instanceof HTMLElement) ||
      e.target.closest('input,textarea,select,dialog,video,audio,[contenteditable]')
    )
      return;
    if (e.key === 'Escape') this.clearSelection();
    else if (e.code === 'KeyI') this.mark(true);
    else if (e.code === 'KeyO') this.mark(false);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      player.pause();
      this.seek(player.currentTime + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.01));
    } else if (e.code === 'Space' && !e.target.closest('button,a') && !e.repeat) {
      if (player.paused) void player.play().catch(() => this.error.set(this.t.preview));
      else player.pause();
    } else return;
    e.preventDefault();
  }
  seek(start: number, end = 0) {
    const player = this.player()?.nativeElement;
    if (!player) return;
    this.until = end;
    this.playhead = Math.min(this.duration || start, Math.max(0, start));
    player.currentTime = this.playhead;
    if (end) void player.play().catch(() => this.error.set(this.t.preview));
  }
  tick(player: HTMLMediaElement) {
    this.playhead = player.currentTime;
    if (this.until && player.currentTime >= this.until) {
      player.pause();
      this.until = 0;
    }
  }
  mark(start: boolean) {
    const time = this.player()?.nativeElement.currentTime ?? 0;
    if (start) {
      this.start = time;
      if (this.end <= time) this.end = this.duration;
    } else {
      this.end = time;
      if (this.start >= time) this.start = 0;
    }
    this.invalidate();
  }
  export() {
    this.invalidate();
    this.timeline()?.stop();
    let ranges =
      this.timeline()?.track.clips ?? selection(this.duration, this.start, this.end, this.remove);
    if (this.silence && this.samples) ranges = audible(this.samples, ranges, this.level, this.gap);
    const length = ranges.reduce((n, r) => n + r.end - r.start, 0);
    if (
      !length ||
      !Number.isFinite(length) ||
      (this.silence && (this.gap < 0.3 || this.gap > 10)) ||
      (this.format === 'gif' &&
        (length > 20.001 ||
          this.width < 64 ||
          this.width > 1280 ||
          this.fps < 1 ||
          this.fps > 30)) ||
      this.gain < -30 ||
      this.gain > 24
    ) {
      this.error.set(this.t.invalid);
      return;
    }
    if (this.sound && !this.samples) {
      this.error.set(this.t.audioOnly);
      return;
    }
    if (ranges.length > 600) {
      this.error.set(this.t.error);
      return;
    }
    const args = command(
      this.format,
      ranges,
      !!this.samples,
      this.gain,
      this.normalize,
      this.width,
      this.fps,
    );
    this.run(args, 'out.' + this.format, (bytes) => {
      this.size.set((bytes.length / 1048576).toFixed(2) + ' MB');
      this.result.set(URL.createObjectURL(new Blob([bytes], { type: types[this.format] })));
    });
  }
  script = '';
  private recognized?: { language: string; words: Word[] };
  private applyWords(words: Word[]) {
    this.cues.set(buildCues(words, this.script));
    this.showLatest(false);
  }
  recognize() {
    if (!this.samples || (this.cues().length && !confirm(this.t.discard))) return;
    this.cancel();
    this.busy.set(this.t.loading);
    this.error.set('');
    if (this.recognized?.language === this.language) {
      this.cancel();
      this.applyWords(this.recognized.words);
      return;
    }
    const language = this.language;
    this.speech = transcribe(
      this.samples,
      models[this.language],
      (percent, loading) => {
        this.progress.set(percent);
        this.busy.set(loading ? this.t.loading : this.t.transcribe);
      },
      (words) => {
        this.cancel();
        if (!words.length) this.error.set(this.t.empty);
        else {
          this.recognized = { language, words };
          this.applyWords(words);
        }
      },
      () => {
        this.cancel();
        this.error.set(this.t.error);
      },
    );
  }
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private injector = inject(Injector);
  private showLatest(edit: boolean) {
    afterNextRender(
      () => {
        const list = this.host.nativeElement.querySelector('.list');
        if (!list) return;
        list.scrollTop = 0;
        if (edit) list.querySelector('textarea')?.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }
  add() {
    this.error.set('');
    const start = this.cues().at(-1)?.end ?? 0;
    this.cues.update((items) => [...items, { start, end: start + 2, text: '' }]);
    this.showLatest(true);
  }
  delete(index: number) {
    this.error.set('');
    this.cues.update((items) => items.filter((_, i) => i !== index));
  }
  download(format: string) {
    const items = this.cues();
    const issue = captionIssue(items, format);
    if (issue) {
      this.error.set(this.t[issue.key].replace('{n}', String(issue.index + 1)));
      this.host.nativeElement
        .querySelector('.cue[data-index="' + issue.index + '"]')
        ?.querySelector<HTMLElement>(issue.field)
        ?.focus();
      return;
    }
    this.error.set('');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([captions(items, format)], { type: 'text/plain;charset=utf-8' }),
    );
    link.download = this.base + '.' + format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  cancelIndex() {
    this.cancel();
    if (this.screen) this.error.set(this.t.indexError);
  }
  cancel() {
    this.worker?.terminate();
    this.worker = undefined;
    this.loaded = false;
    this.speech?.terminate();
    this.speech = undefined;
    this.busy.set('');
    this.progress.set(-1);
  }
  clear() {
    this.cancel();
    this.invalidate();
    URL.revokeObjectURL(this.url);
    this.url = '';
    this.file = undefined;
    this.samples = undefined;
    this.duration = 0;
    this.playhead = 0;
    this.pointer = undefined;
    this.until = 0;
    this.previewError = false;
    this.ready.set(false);
    this.peaks.set([]);
    this.cues.set([]);
    this.recognized = undefined;
    this.script = '';
  }
  replace() {
    if (
      (this.timeline()?.track.canUndo || this.recorded || this.result() || this.cues().length) &&
      !confirm(this.t.discard)
    )
      return;
    this.clear();
  }
  ngOnDestroy() {
    this.clear();
  }
}
