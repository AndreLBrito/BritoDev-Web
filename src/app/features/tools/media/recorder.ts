import { Component, OnDestroy, signal, input, output } from '@angular/core';
import { Capture } from './capture';
import type copy from './copy.json';
import { stamp } from './editing';

@Component({
  selector: 'app-media-recorder',
  templateUrl: './recorder.html',
  styleUrl: './controls.scss',
})
export class Recorder implements OnDestroy {
  readonly screen = input(false);
  readonly t = input.required<typeof copy.en>();
  readonly saved = output<File>();
  readonly active = output<boolean>();
  readonly state = signal<'idle' | 'opening' | 'running' | 'paused' | 'saving'>('idle');
  readonly preview = signal<MediaStream | null>(null);
  readonly clock = signal('');
  readonly notice = signal('');
  options = { mic: true, camera: false, system: false, corner: 0, delay: false };
  private capture?: Capture;
  private recorder?: MediaRecorder;
  private timer?: number;
  private elapsed = 0;
  private started = 0;
  async start() {
    const capture = (this.capture = new Capture());
    this.state.set('opening');
    this.notice.set('');
    this.active.emit(true);
    try {
      const { output, trigger, noSystem } = await capture.open({
        ...this.options,
        screen: this.screen(),
      });
      if (this.capture !== capture) return;
      if (noSystem) this.notice.set(this.t().noSystem);
      if (this.screen()) this.preview.set(new MediaStream(output.getVideoTracks()));
      trigger.onended = () => this.stop();
      if (this.options.delay) {
        for (let i = 3; i > 0; i--) {
          if (this.capture !== capture) return;
          this.clock.set(String(i));
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
      if (this.capture !== capture) return;
      const recorder = (this.recorder = new MediaRecorder(output));
      const chunks: Blob[] = [];
      let size = 0;
      recorder.ondataavailable = (e) => {
        if (e.data.size) {
          chunks.push(e.data);
          size += e.data.size;
        }
        if (size >= 148000000 && recorder.state !== 'inactive') {
          this.notice.set(this.t().limit);
          this.stop();
        }
      };
      recorder.onerror = () => this.notice.set(this.t().error);
      recorder.onstop = () => {
        if (this.capture !== capture) return;
        this.finish();
        if (!size) {
          this.notice.set(this.t().error);
          return;
        }
        const type = chunks[0].type.split(';')[0] || recorder.mimeType.split(';')[0];
        const ext = type === 'audio/mp4' ? 'm4a' : type.split('/')[1] || 'webm';
        this.saved.emit(new File(chunks, 'britodev-' + Date.now() + '.' + ext, { type }));
      };
      recorder.start(1000);
      this.elapsed = 0;
      this.started = performance.now();
      this.clock.set('00:00:00');
      this.state.set('running');
      this.timer = window.setInterval(() => {
        const seconds =
          (this.elapsed + (recorder.state === 'recording' ? performance.now() - this.started : 0)) /
          1000;
        this.clock.set(stamp(seconds).slice(0, 8));
        if (seconds >= 1799) {
          this.notice.set(this.t().limit);
          this.stop();
        }
      }, 250);
    } catch {
      if (this.capture === capture) {
        this.finish();
        this.notice.set(this.t().permission);
      }
    }
  }
  pause() {
    const r = this.recorder!;
    if (r.state === 'recording') {
      this.elapsed += performance.now() - this.started;
      r.pause();
      this.state.set('paused');
    } else if (r.state === 'paused') {
      this.started = performance.now();
      r.resume();
      this.state.set('running');
    }
  }
  stop() {
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.state.set('saving');
      this.recorder.stop();
    } else if (!this.recorder) this.finish();
  }
  private finish() {
    clearInterval(this.timer);
    this.capture?.close();
    this.capture = undefined;
    this.recorder = undefined;
    this.preview.set(null);
    this.clock.set('');
    this.active.emit(false);
    this.state.set('idle');
  }
  ngOnDestroy() {
    this.stop();
    this.finish();
  }
}
