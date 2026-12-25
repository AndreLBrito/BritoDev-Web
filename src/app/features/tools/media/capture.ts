import { Microphone } from '../teleprompter/microphone';
export interface CaptureOptions {
  screen: boolean;
  mic: boolean;
  camera: boolean;
  system: boolean;
  corner: number;
}
export class Capture {
  private streams: MediaStream[] = [];
  private videos: HTMLVideoElement[] = [];
  private mixer?: AudioContext;
  private mic?: MediaStream;
  private timer?: number;
  private closed = false;
  private microphone = new Microphone();
  private track(stream: MediaStream) {
    if (this.closed) {
      stream.getTracks().forEach((t) => t.stop());
      throw Error();
    }
    this.streams.push(stream);
    return stream;
  }
  private async video(stream: MediaStream) {
    const v = document.createElement('video');
    this.videos.push(v);
    v.muted = true;
    v.playsInline = true;
    v.srcObject = new MediaStream(stream.getVideoTracks());
    await v.play();
    return v;
  }
  async open(o: CaptureOptions) {
    const devices = navigator.mediaDevices;
    const display = o.screen
      ? this.track(await devices.getDisplayMedia({ video: true, audio: o.system }))
      : undefined;
    const camera =
      o.camera && display ? this.track(await devices.getUserMedia({ video: true })) : undefined;
    if (o.mic) {
      this.mic = await this.microphone.acquire();
      if (this.closed) {
        this.microphone.release(this.mic);
        this.mic = undefined;
        throw Error();
      }
    }
    const output = this.track(new MediaStream());
    const sources = [display, this.mic].filter(
      (s): s is MediaStream => !!s?.getAudioTracks().length,
    );
    if (sources.length === 2) {
      const mixer = (this.mixer = new AudioContext());
      const destination = mixer.createMediaStreamDestination();
      for (const source of sources) mixer.createMediaStreamSource(source).connect(destination);
      await mixer.resume();
      output.addTrack(destination.stream.getAudioTracks()[0]);
    } else if (sources.length) output.addTrack(sources[0].getAudioTracks()[0]);
    if (display && camera) {
      const [screen, cam] = await Promise.all([this.video(display), this.video(camera)]);
      if (this.closed) throw Error();
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(1920, screen.videoWidth);
      canvas.height = Math.round((canvas.width * screen.videoHeight) / screen.videoWidth);
      const ctx = canvas.getContext('2d')!;
      const draw = () => {
        ctx.drawImage(screen, 0, 0, canvas.width, canvas.height);
        const w = canvas.width * 0.22,
          h = (w * cam.videoHeight) / cam.videoWidth;
        ctx.drawImage(
          cam,
          o.corner % 2 ? 16 : canvas.width - w - 16,
          o.corner > 1 ? 16 : canvas.height - h - 16,
          w,
          h,
        );
      };
      draw();
      this.timer = window.setInterval(draw, 1000 / 25);
      output.addTrack(canvas.captureStream(25).getVideoTracks()[0]);
    } else if (display) output.addTrack(display.getVideoTracks()[0]);
    const trigger = display?.getVideoTracks()[0] ?? this.mic?.getAudioTracks()[0];
    if (!trigger || trigger.readyState === 'ended' || this.closed) throw Error();
    return { output, trigger, noSystem: !!display && o.system && !display.getAudioTracks().length };
  }
  close() {
    this.closed = true;
    clearInterval(this.timer);
    for (const v of this.videos) v.srcObject = null;
    for (const s of this.streams) s.getTracks().forEach((t) => t.stop());
    if (this.mic) this.microphone.release(this.mic);
    this.mic = undefined;
    void this.mixer?.close();
  }
}
