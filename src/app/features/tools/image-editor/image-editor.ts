import { Component, inject, signal, OnDestroy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import {
  LucideImageUp,
  LucideDownload,
  LucideRotateCw,
  LucideRotateCcw,
  LucideFlipHorizontal,
  LucideFlipVertical,
} from '@lucide/angular';
import { LanguageService, SupportedLanguage } from '../../../shared/i18n/language.service';
import pages from '../../../shared/i18n/image-pages.json';
import voice from '../../../shared/i18n/teleprompter.json';
import copy from './copy.json';
import { Rect, dimensions, selection, validSize } from './geometry';
import { render, Settings } from './render';

@Component({
  selector: 'app-image-editor',
  templateUrl: './image-editor.html',
  styleUrl: './image-editor.scss',
  imports: [
    LucideImageUp,
    LucideDownload,
    LucideRotateCw,
    LucideRotateCcw,
    LucideFlipHorizontal,
    LucideFlipVertical,
  ],
  host: { '(document:paste)': 'paste($event)' },
})
export class ImageEditor implements OnDestroy {
  private route = inject(ActivatedRoute).snapshot.data;
  readonly i18n = inject(LanguageService);
  readonly lang = this.route['language'] as SupportedLanguage;
  readonly page = this.route['page'] as keyof typeof pages;
  readonly info = pages[this.page][this.lang];
  readonly links = [
    pages.editor,
    pages.compress,
    pages.convert,
    pages.resize,
    pages.crop,
    pages.rotate,
  ].map((p) => p[this.lang]);
  readonly tele = voice[this.lang];
  readonly t = copy[this.lang];
  readonly formats = ['webp', 'jpeg', 'png', 'avif'];
  readonly fields = ['x', 'y', 'width', 'height'] as const;
  readonly axes = ['width', 'height'] as const;
  readonly tabs = ['compress', 'resize', 'crop', 'rotate'] as const;
  tab = this.initialTab();
  private initialTab() {
    return this.tabs.find((v) => v === this.page) ?? 'compress';
  }
  private bitmap?: ImageBitmap;
  private request = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private controller?: AbortController;
  file?: File;
  original = '';
  result = signal('');
  bytes = signal(0);
  busy = signal(false);
  error = signal('');
  loaded = signal(false);
  compare = false;
  locked = true;
  drag = false;
  private start?: { x: number; y: number };
  box?: Rect;
  s!: Settings;
  constructor() {
    this.i18n.setLanguage(this.lang);
    this.i18n.setPage(this.page);
  }
  get name() {
    return (
      this.file?.name.replace(/.[^.]+$/, '') +
      '-britodev.' +
      (this.s.format === 'jpeg' ? 'jpg' : this.s.format)
    );
  }
  get source() {
    return { x: 0, y: 0, width: this.bitmap!.width, height: this.bitmap!.height };
  }
  size(n: number) {
    return (
      new Intl.NumberFormat(this.lang, { maximumFractionDigits: 1 }).format(
        n >= 1048576 ? n / 1048576 : n / 1024,
      ) + (n >= 1048576 ? ' MB' : ' KB')
    );
  }
  delta() {
    const d = Math.round((this.bytes() / this.file!.size - 1) * 100);
    return (d > 0 ? '+' : '') + d + '%';
  }
  paste(e: ClipboardEvent) {
    if (this.page !== 'catalog') this.open(e.clipboardData?.files[0]);
  }
  drop(e: DragEvent) {
    e.preventDefault();
    this.drag = false;
    this.open(e.dataTransfer?.files[0]);
  }
  async open(file?: File) {
    if (!file) return;
    const id = ++this.request;
    this.cancel();
    this.busy.set(true);
    this.error.set('');
    try {
      if (!this.formats.some((f) => file.type === 'image/' + f)) throw new Error();
      const bitmap = await createImageBitmap(file);
      if (id !== this.request) {
        bitmap.close();
        return;
      }
      if (!validSize(bitmap.width, bitmap.height)) {
        bitmap.close();
        this.error.set(this.t.size);
        this.busy.set(false);
        return;
      }
      this.release();
      this.file = file;
      this.bitmap = bitmap;
      this.original = URL.createObjectURL(file);
      this.reset();
      this.loaded.set(true);
    } catch {
      if (id === this.request) {
        this.busy.set(false);
        this.error.set(this.t.error);
      }
    }
  }
  reset() {
    this.tab = this.initialTab();
    this.locked = true;
    this.compare = false;
    this.box = undefined;
    const crop = this.source;
    const format = this.file!.type.slice(6);
    this.s = {
      crop,
      width: crop.width,
      height: crop.height,
      angle: 0,
      horizontal: false,
      vertical: false,
      quality: 82,
      format:
        this.page === 'compress' ||
        this.page === 'editor' ||
        (this.page === 'convert' && format !== 'webp')
          ? 'webp'
          : this.page === 'convert'
            ? 'png'
            : format,
    };
    this.update();
  }
  switchTab(tab: typeof this.tab) {
    this.tab = tab;
    this.compare = false;
  }
  crop(rect: Rect) {
    this.s.crop = rect;
    Object.assign(this.s, dimensions(rect, this.s.angle));
    this.update();
  }
  edge(key: keyof Rect, n: number) {
    const r = { ...this.s.crop, [key]: Math.round(n) };
    r.x = Math.max(0, Math.min(r.x, this.source.width - 1));
    r.y = Math.max(0, Math.min(r.y, this.source.height - 1));
    r.width = Math.max(1, Math.min(r.width, this.source.width - r.x));
    r.height = Math.max(1, Math.min(r.height, this.source.height - r.y));
    this.crop(r);
  }
  point(e: PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return {
      x: Math.round(this.source.width * Math.min(1, Math.max(0, (e.clientX - r.x) / r.width))),
      y: Math.round(this.source.height * Math.min(1, Math.max(0, (e.clientY - r.y) / r.height))),
    };
  }
  begin(e: PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.start = this.point(e);
  }
  move(e: PointerEvent) {
    if (this.start) this.box = selection(this.start, this.point(e));
  }
  end(e: PointerEvent) {
    this.move(e);
    if (this.box?.width && this.box.height) this.crop(this.box);
    this.start = this.box = undefined;
  }
  preset(value: string) {
    if (!value) return;
    const [width, height] = value.split('x').map(Number);

    const ratio = this.s.angle % 180 ? height / width : width / height;
    const w = Math.min(this.source.width, Math.max(1, Math.round(this.source.height * ratio)));
    const h = Math.min(this.source.height, Math.max(1, Math.round(this.source.width / ratio)));
    this.s.crop = {
      x: Math.floor((this.source.width - w) / 2),
      y: Math.floor((this.source.height - h) / 2),
      width: w,
      height: h,
    };
    this.s.width = width;
    this.s.height = height;
    this.locked = true;
    this.update();
  }
  resize(axis: 'width' | 'height', n: number) {
    this.s[axis] = Math.round(n);
    const { width, height } = dimensions(this.s.crop, this.s.angle);
    if (this.locked) {
      if (axis === 'width') this.s.height = Math.max(1, Math.round((n * height) / width));
      else this.s.width = Math.max(1, Math.round((n * width) / height));
    }
    this.update();
  }
  rotate(step: number) {
    const s = this.s;
    s.angle = (s.angle + step + 360) % 360;
    [s.width, s.height] = [s.height, s.width];
    [s.horizontal, s.vertical] = [s.vertical, s.horizontal];
    this.update();
  }
  update() {
    this.cancel();
    this.compare = false;
    this.error.set('');
    this.busy.set(false);
    if (!validSize(this.s.width, this.s.height)) {
      this.error.set(this.t.size);
      return;
    }
    this.busy.set(true);
    const controller = (this.controller = new AbortController());
    this.timer = setTimeout(async () => {
      try {
        const blob = await render(this.bitmap!, this.s, controller.signal);
        if (controller.signal.aborted) return;
        URL.revokeObjectURL(this.result());
        this.result.set(URL.createObjectURL(blob));
        this.bytes.set(blob.size);
      } catch {
        if (!controller.signal.aborted) this.error.set(this.t.error);
      } finally {
        if (!controller.signal.aborted) this.busy.set(false);
      }
    }, 180);
  }
  private cancel() {
    clearTimeout(this.timer);
    this.controller?.abort();
  }
  private release() {
    this.bitmap?.close();
    URL.revokeObjectURL(this.original);
    URL.revokeObjectURL(this.result());
    this.result.set('');
    this.bytes.set(0);
  }
  ngOnDestroy() {
    this.request++;
    this.cancel();
    this.release();
  }
}
