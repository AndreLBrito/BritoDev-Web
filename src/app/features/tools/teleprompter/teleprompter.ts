import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  inject,
  signal,
  viewChild,
  ElementRef,
  OnDestroy,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import {
  LucidePlay,
  LucidePause,
  LucideRotateCcw,
  LucideChevronLeft,
  LucideChevronRight,
  LucideMaximize,
  LucideMinimize,
  LucideSquarePen,
  LucideClock3,
} from '@lucide/angular';
import { LanguageService, SupportedLanguage } from '../../../shared/i18n/language.service';
import { VoiceInput } from './voice-input';
import { VoiceTracker } from './voice-tracker';
import { ScriptEditor } from './script-editor';
import { ReadingDisplay } from './reading-display';
import { copy } from './copy';
import { splitScript, duration } from './script-parser';
const key = 'britodev-teleprompter-';
@Component({
  selector: 'app-teleprompter',
  templateUrl: './teleprompter.html',
  styleUrl: './teleprompter.scss',
  imports: [
    NgTemplateOutlet,
    ScriptEditor,
    ReadingDisplay,
    LucidePlay,
    LucidePause,
    LucideRotateCcw,
    LucideChevronLeft,
    LucideChevronRight,
    LucideMaximize,
    LucideMinimize,
    LucideSquarePen,
    LucideClock3,
  ],
  host: {
    '(document:keydown)': 'onKey($event)',
    '(document:visibilitychange)': 'pauseIfHidden()',
    '(document:fullscreenchange)': 'syncScreen()',
  },
})
export class Teleprompter implements OnDestroy {
  protected get portuguese() {
    return this.language === 'pt-BR';
  }
  protected readonly voice = signal(false);
  protected readonly loading = signal(false);
  protected readonly progress = signal(-1);
  protected readonly word = signal(0);
  protected readonly message = signal('');
  protected readonly waiting = signal(false);
  private readonly input = new VoiceInput();
  private tracker?: VoiceTracker;
  private attempt = 0;

  protected readonly cached = signal(false);
  protected readonly cacheStatus = signal('');
  protected removeModel() {
    if (this.voice()) this.disableVoice();
    const request = indexedDB.deleteDatabase('/vosk');
    request.onsuccess = () => {
      this.cached.set(false);
      this.save('voiceReady', 'false');
      this.cacheStatus.set('Modelo removido deste navegador.');
    };
    request.onblocked = () =>
      this.cacheStatus.set('Feche as outras abas do teleprompter para concluir.');
    request.onerror = () => this.cacheStatus.set('Não foi possível remover o modelo.');
  }

  private async hasModel() {
    try {
      if (typeof indexedDB.databases === 'function') {
        const databases = await indexedDB.databases();
        return databases.some((db) => db.name === '/vosk');
      }
    } catch {
      /* A browser may restrict database enumeration. */
    }
    return this.cached() || this.read('voiceReady') === 'true';
  }

  protected async ask(dialog: HTMLDialogElement, details = false) {
    this.stop();
    this.cacheStatus.set('');
    this.cached.set(await this.hasModel());
    if (dialog.open || this.loading() || !dialog.isConnected) return;
    if (this.cached() && !details) {
      this.enableVoice();
      return;
    }
    dialog.showModal();
  }

  protected enableVoice() {
    this.stop();
    this.message.set('');
    this.progress.set(-1);
    this.loading.set(true);
    try {
      this.input.load(
        (percent) => this.progress.set(percent),
        () => {
          this.loading.set(false);
          this.cached.set(true);
          this.save('voiceReady', 'true');
          this.voice.set(true);
          this.tracker = new VoiceTracker(this.lines());
          this.jump(this.index());
        },
        (text, final) => {
          if (!this.running() || !this.tracker) return;
          const position = this.tracker.accept(text, final);
          this.index.set(position.line);
          this.word.set(position.word);
          if (position.finished) {
            this.stop();
            this.finished.set(true);
          }
        },
        () => this.failVoice(),
      );
    } catch {
      this.failVoice();
    }
  }

  private failVoice() {
    this.disableVoice();
    this.message.set(
      'Não foi possível carregar o reconhecimento. Verifique a conexão e o armazenamento do navegador e tente novamente.',
    );
  }

  protected disableVoice() {
    this.stop();
    this.input.dispose();
    this.voice.set(false);
    this.loading.set(false);
    this.tracker = undefined;
    this.message.set('');
    this.jump(this.index());
  }

  private async listen() {
    const attempt = ++this.attempt;
    this.message.set('');
    this.waiting.set(true);
    this.tracker?.resume();
    try {
      const started = await this.input.start(this.lines(), () => {
        this.stop();
        this.message.set('Microfone desconectado. Reconecte e inicie novamente.');
      });
      if (started && attempt === this.attempt) {
        this.waiting.set(false);
        this.running.set(true);
      }
    } catch {
      if (attempt !== this.attempt) return;
      this.stop();
      this.message.set(
        'Microfone indisponível. Verifique a permissão e a entrada de áudio e tente novamente.',
      );
    }
  }

  private readonly i18n = inject(LanguageService);
  private readonly language = inject(ActivatedRoute).snapshot.data['language'] as SupportedLanguage;
  protected readonly t = copy[this.language];
  protected readonly canSave = signal(true);
  protected readonly script = signal(this.read('script')?.trim() || this.t.sample);
  protected readonly lines = computed(() => splitScript(this.script()));
  protected readonly speed = signal(this.setting('speed', 110, 50, 220));
  protected readonly size = signal(
    this.setting('size', window.innerWidth < 640 ? 28 : 46, 22, 110),
  );
  protected readonly delay = signal(this.read('delay') !== 'false');
  protected readonly full = signal(false);
  protected readonly running = signal(false);
  protected readonly count = signal(0);
  protected readonly index = signal(0);
  protected readonly finished = signal(false);
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly editor = viewChild.required(ScriptEditor);
  private readonly durations = computed(() => this.lines().map((s) => duration(s, this.speed())));
  private readonly totals = computed(() => {
    const times = this.durations();
    const totals = [...times];
    for (let i = times.length - 2; i >= 0; i--) totals[i] += totals[i + 1];
    return totals;
  });
  protected readonly fraction = signal(0);
  protected readonly remaining = computed(() => {
    const i = this.index();
    const seconds = Math.ceil(this.totals()[i] - this.fraction() * this.durations()[i]);
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  });
  private timer?: number;
  private last = 0;
  private until = 0;
  constructor() {
    this.i18n.setLanguage(this.language);
    this.i18n.setPage('teleprompter');
  }

  private read(name: string) {
    try {
      return localStorage.getItem(key + name);
    } catch {
      this.canSave.set(false);
      return null;
    }
  }

  private setting(name: string, fallback: number, min: number, max: number) {
    const value = Number(this.read(name));
    return value >= min && value <= max ? value : fallback;
  }

  private save(name: string, value: string) {
    try {
      localStorage.setItem(key + name, value);
    } catch {
      this.canSave.set(false);
    }
  }

  protected configure(name: 'speed' | 'size', value: number) {
    const range = name === 'speed' ? [50, 220] : [22, 110];
    const next = Math.max(range[0], Math.min(range[1], value));
    this[name].set(next);
    this.save(name, String(next));
  }

  protected setCountdown(value: boolean) {
    this.delay.set(value);
    this.save('delay', String(value));
  }

  protected edit() {
    this.stop();
    this.editor().open(this.script());
  }

  protected apply(text: string) {
    this.script.set(text);
    this.save('script', text);
    if (this.voice()) this.tracker = new VoiceTracker(this.lines());
    this.jump(0);
  }

  protected jump(index: number) {
    this.index.set(Math.max(0, Math.min(this.lines().length - 1, index)));
    if (this.voice()) {
      this.tracker?.seek(this.index());
      this.word.set(0);
      if (this.running() || this.waiting()) {
        this.stop();
        void this.listen();
      }
    }
    this.finished.set(false);
    this.fraction.set(0);
    this.count.set(0);
    this.until = 0;
    this.last = performance.now();
  }

  protected stop() {
    this.attempt++;
    this.waiting.set(false);
    this.input.stop();
    window.clearInterval(this.timer);
    this.running.set(false);
    this.count.set(0);
  }

  protected toggle() {
    if (this.loading()) return;
    if (this.waiting()) {
      this.stop();
      return;
    }
    if (this.running()) {
      this.stop();
      return;
    }
    if (this.finished()) this.jump(0);
    if (this.voice()) {
      void this.listen();
      return;
    }
    this.running.set(true);
    this.last = performance.now();
    this.count.set(this.delay() && !this.index() && !this.fraction() ? 3 : 0);
    this.until = this.last + this.count() * 1000;
    this.timer = window.setInterval(() => this.advance(), 50);
  }

  private advance() {
    const now = performance.now();
    if (now < this.until) {
      this.count.set(Math.ceil((this.until - now) / 1000));
      return;
    }
    this.count.set(0);
    const elapsed = now - Math.max(this.last, this.until);
    this.last = now;
    this.fraction.update((f) => Math.min(1, f + elapsed / 1000 / this.durations()[this.index()]));
    if (this.fraction() < 1) return;
    if (this.index() + 1 < this.lines().length) this.jump(this.index() + 1);
    else {
      this.stop();
      this.finished.set(true);
    }
  }

  protected async screen() {
    const stage = this.stage().nativeElement;
    if (this.full()) {
      this.full.set(false);
      if (document.fullscreenElement === stage) await document.exitFullscreen();
    } else {
      this.full.set(true);
      stage.querySelector<HTMLButtonElement>('.display')?.focus({ preventScroll: true });
      try {
        await stage.requestFullscreen();
      } catch {
        /* CSS keeps the reader expanded when native fullscreen is unavailable. */
      }
    }
  }

  protected syncScreen() {
    this.full.set(document.fullscreenElement === this.stage().nativeElement);
  }

  protected pauseIfHidden() {
    if (document.hidden) this.stop();
  }

  protected onKey(event: KeyboardEvent) {
    if (event.ctrlKey || event.altKey || event.metaKey || document.querySelector('dialog[open]'))
      return;
    const target = event.target as HTMLElement;
    if (target.matches('textarea,select,input') && event.key !== 'Escape') return;
    if (
      event.key === ' ' &&
      target.matches('button:focus-visible') &&
      !target.closest('.display,.primary')
    )
      return;
    switch (event.key.toLowerCase()) {
      case ' ':
        if (!event.repeat) this.toggle();
        break;
      case 'arrowright':
        this.jump(this.index() + 1);
        break;
      case 'arrowleft':
        this.jump(this.index() - 1);
        break;
      case 'arrowup':
        if (this.voice()) return;
        this.configure('speed', this.speed() + 5);
        break;
      case 'arrowdown':
        if (this.voice()) return;
        this.configure('speed', this.speed() - 5);
        break;
      case 'home':
        this.stop();
        this.jump(0);
        break;
      case 'escape':
        if (!this.full()) return;
        void this.screen();
        break;
      case 'f':
        if (!event.repeat) void this.screen();
        break;
      default:
        return;
    }
    event.preventDefault();
  }
  ngOnDestroy() {
    this.stop();
    this.input.dispose();
  }
}
