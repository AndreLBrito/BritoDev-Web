import { inject } from '@angular/core';
import { Microphone } from './microphone';
import type { ServerMessage } from 'vosk-browser/dist/interfaces';
import { grammar } from './voice-tracker';

type VoiceMessage = ServerMessage | { event: 'progress'; percent: number };

export class VoiceInput {
  private readonly microphone = inject(Microphone);
  private worker?: Worker;
  private context?: AudioContext;
  private stream?: MediaStream;
  private node?: AudioWorkletNode;
  private session = 0;
  private timer?: number;
  private active = false;

  load(
    progress: (percent: number) => void,
    ready: () => void,
    result: (text: string, final: boolean) => void,
    fail: () => void,
  ) {
    const worker = (this.worker = new Worker('/voice/recognition.js'));
    this.timer = window.setTimeout(fail, 300000);
    worker.onerror = fail;
    worker.onmessage = ({ data }: MessageEvent<VoiceMessage | undefined>) => {
      if (!data || worker !== this.worker) return;
      if (data.event === 'progress') {
        progress(data.percent);
        return;
      }
      if (data.event === 'error') {
        fail();
        return;
      }
      if (data.event === 'load') {
        window.clearTimeout(this.timer);
        if (data.result) ready();
        else fail();
        return;
      }
      if (!this.active || data.recognizerId !== String(this.session)) return;
      if (data.event === 'partialresult') result(data.result.partial, false);
      else result(data.result.text, true);
    };
    worker.postMessage({ action: 'set', key: 'logLevel', value: -1 });
    worker.postMessage({ action: 'load', modelUrl: '/voice/pt-0.3.tar.gz' });
  }

  async start(lines: string[], ended: () => void) {
    const session = ++this.session;
    const context = (this.context = new AudioContext({ sampleRate: 16000 }));
    await context.resume();
    if (session !== this.session) return false;
    const stream = await this.microphone.acquire();
    if (session !== this.session) {
      this.microphone.release(stream);
      return false;
    }
    this.stream = stream;
    stream.getAudioTracks()[0].onended = ended;
    await context.audioWorklet.addModule('/voice/samples.js');
    if (session !== this.session) return false;
    const node = (this.node = new AudioWorkletNode(context, 'voice-samples'));
    const recognizerId = String(session);
    const sampleRate = context.sampleRate;
    this.worker?.postMessage({
      action: 'create',
      recognizerId,
      sampleRate,
      grammar: grammar(lines),
    });
    this.active = true;
    node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (this.session === session)
        this.worker?.postMessage({ action: 'audioChunk', data, sampleRate, recognizerId }, [
          data.buffer as ArrayBuffer,
        ]);
    };
    context.createMediaStreamSource(stream).connect(node);
    node.connect(context.destination);
    return true;
  }
  stop() {
    if (this.active)
      this.worker?.postMessage({ action: 'remove', recognizerId: String(this.session) });
    this.active = false;
    this.session++;
    this.node?.disconnect();
    this.node?.port.close();
    if (this.stream) this.microphone.release(this.stream);
    if (this.context) void this.context.close();
    this.context = undefined;
    this.node = undefined;
    this.stream = undefined;
  }
  dispose() {
    window.clearTimeout(this.timer);
    this.stop();
    this.worker?.terminate();
    this.worker = undefined;
  }
}
