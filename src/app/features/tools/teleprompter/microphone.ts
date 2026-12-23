import { Injectable } from '@angular/core';

// Keep one capture source per teleprompter. Each consumer owns a separate track.
@Injectable()
export class Microphone {
  private source?: Promise<MediaStream>;
  private users = 0;

  async acquire() {
    this.users++;
    try {
      const stream = await (this.source ??= navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1 },
        video: false,
      }));
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState === 'ended') throw Error('Microfone indisponível');
      return stream.clone();
    } catch (error) {
      this.release();
      throw error;
    }
  }

  release(stream?: MediaStream) {
    stream?.getTracks().forEach((track) => track.stop());
    if (--this.users === 0) {
      const source = this.source;
      this.source = undefined;
      void source?.then(
        (s) => s.getTracks().forEach((track) => track.stop()),
        () => undefined,
      );
    }
  }
}
