import {
  Component,
  inject,
  input,
  signal,
  viewChild,
  ElementRef,
  OnDestroy,
  output,
} from '@angular/core';
import {
  LucideMic,
  LucideSquare,
  LucidePause,
  LucidePlay,
  LucideDownload,
  LucideTrash2,
  LucideAudioLines,
} from '@lucide/angular';
import { Microphone } from './microphone';
import { copy } from './copy';

interface Take {
  id: number;
  audio: Blob;
  duration: string;
  name: string;
  url: string;
  downloaded: boolean;
}

@Component({
  selector: 'app-audio-recorder',
  templateUrl: './audio-recorder.html',
  styleUrl: './audio-recorder.scss',
  imports: [
    LucideMic,
    LucidePause,
    LucidePlay,
    LucideSquare,
    LucideDownload,
    LucideTrash2,
    LucideAudioLines,
  ],
  host: { '(window:beforeunload)': 'warn($event)', '(window:pagehide)': 'stop()' },
})
export class AudioRecorder implements OnDestroy {
  readonly labels = input.required<typeof copy.en>();
  readonly reviewing = output<void>();
  protected readonly state = signal<'idle' | 'request' | 'recording' | 'paused' | 'saving'>('idle');
  protected readonly error = signal('');
  protected readonly elapsed = signal('00:00');
  protected readonly takes = signal<Take[]>([]);
  protected readonly supported =
    typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  private readonly library = viewChild.required<ElementRef<HTMLDialogElement>>('library');
  private readonly microphone = inject(Microphone);
  private sequence = 0;
  protected readonly converting = signal<number | null>(null);
  private recorder?: MediaRecorder;
  private stream?: MediaStream;
  private attempt = 0;
  private timer?: number;
  private since = 0;
  private previous = 0;
  private destroyed = false;

  protected async start() {
    if (this.state() !== 'idle') return;
    this.error.set('');
    this.state.set('request');
    const attempt = ++this.attempt;
    try {
      const stream = await this.microphone.acquire();
      if (this.attempt !== attempt) {
        this.microphone.release(stream);
        return;
      }
      this.stream = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(
        (type) => MediaRecorder.isTypeSupported(type),
      );
      const recorder = (this.recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 128000,
      }));
      const chunks: Blob[] = [];
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        this.release();
        if (this.destroyed) return;
        this.state.set('idle');
        if (!chunks.length) {
          this.error.set(this.labels().empty);
          return;
        }
        const type = chunks[0].type || recorder.mimeType;
        const extension = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const audio = new Blob(chunks, { type });
        const url = URL.createObjectURL(audio);
        this.takes.update((takes) => [
          {
            id: ++this.sequence,
            audio,
            duration: this.elapsed(),
            name: 'BritoDev-' + stamp + '.' + extension,
            url,
            downloaded: false,
          },
          ...takes,
        ]);
        if (!document.hidden) this.review();
      };
      recorder.onerror = () => {
        this.error.set(this.labels().interrupted);
        this.stop();
      };
      stream.getAudioTracks()[0].onended = () => {
        this.error.set(this.labels().interrupted);
        this.stop();
      };
      recorder.start(1000);
      this.previous = 0;
      this.since = performance.now();
      this.elapsed.set('00:00');
      this.state.set('recording');
      this.timer = window.setInterval(() => this.updateClock(), 250);
    } catch {
      if (attempt !== this.attempt) return;
      this.release();
      this.state.set('idle');
      this.error.set(this.labels().micError);
    }
  }
  private updateClock() {
    const time =
      this.previous + (this.state() === 'recording' ? performance.now() - this.since : 0);
    const seconds = Math.floor(time / 1000);
    this.elapsed.set(
      [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':'),
    );
  }
  protected pause() {
    if (this.state() === 'recording') {
      this.recorder?.pause();
      this.previous += performance.now() - this.since;
      this.state.set('paused');
    } else if (this.state() === 'paused') {
      this.recorder?.resume();
      this.since = performance.now();
      this.state.set('recording');
    }
  }
  protected stop() {
    if (this.state() === 'request') {
      this.attempt++;
      this.state.set('idle');
      return;
    }
    if (!this.recorder || this.state() === 'saving') return;
    this.updateClock();
    this.state.set('saving');
    if (this.recorder.state !== 'inactive') this.recorder.stop();
  }
  private release() {
    window.clearInterval(this.timer);
    if (this.stream) this.microphone.release(this.stream);
    this.stream = undefined;
    this.recorder = undefined;
  }
  protected review() {
    this.reviewing.emit();
    this.library().nativeElement.showModal();
  }
  protected silence() {
    this.library()
      .nativeElement.querySelectorAll('audio')
      .forEach((player) => player.pause());
  }
  protected async downloadWave(take: Take) {
    if (this.converting() !== null) return;
    this.converting.set(take.id);
    try {
      const { exportWave } = await import('./wave');
      const wave = await exportWave(take.audio);
      if (this.destroyed || !this.takes().includes(take)) return;
      const link = document.createElement('a');
      const url = URL.createObjectURL(wave);
      link.href = url;
      link.download = take.name.replace(/\.[^.]+$/, '.wav');
      link.click();
      take.downloaded = true;
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      this.error.set(this.labels().waveError);
    } finally {
      this.converting.set(null);
    }
  }

  protected remove(take: Take) {
    if (!window.confirm(this.labels().confirmDelete)) return;
    URL.revokeObjectURL(take.url);
    this.takes.update((items) => items.filter((item) => item !== take));
    if (!this.takes().length) this.library().nativeElement.close();
  }
  protected warn(event: BeforeUnloadEvent) {
    if (this.state() !== 'idle' || this.takes().some((t) => !t.downloaded)) {
      event.preventDefault();
      event.returnValue = true;
    }
  }
  ngOnDestroy() {
    this.destroyed = true;
    this.stop();
    this.release();
    this.takes().forEach((t) => URL.revokeObjectURL(t.url));
  }
}
