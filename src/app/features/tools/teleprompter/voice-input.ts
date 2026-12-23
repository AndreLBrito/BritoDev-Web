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
  private prepared?: string[];
  private readonly sampleRate = 16000;
  private timer?: number;
  private active = false;

  load(
    model: string,
    progress: (percent: number) => void,
    ready: () => void,
    result: (text: string, final: boolean) => void,
    fail: () => void,
  ) {
    const worker = (this.worker = new Worker('/voice/recognition.js?model=' + model));
    this.timer = window.setTimeout(fail, 300000);
    worker.onerror = fail;
    worker.onmessage = ({ data }: MessageEvent<VoiceMessage | undefined>) => {
      if (!data || worker !== this.worker) return;
      if (data.event === 'progress') {
        progress(data.percent);
        return;
      }
      if (data.event === 'error') {
        if (data.recognizerId && data.recognizerId !== String(this.session)) return;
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
    worker.postMessage({ action: 'load', modelUrl: '/voice/' + model + '.tar.gz' });
  }

  // Prepare the script in the worker before opening the microphone.
  prepare(lines: string[]) {
    if (!this.worker || this.prepared === lines) return;
    this.removeRecognizer();
    this.prepared = lines;
    const recognizerId = String(++this.session);
    this.worker.postMessage({
      action: 'create',
      recognizerId,
      sampleRate: this.sampleRate,
      grammar: grammar(lines),
    });
    const silence = new Float32Array(3200);
    this.worker.postMessage(
      {
        action: 'audioChunk',
        data: silence,
        sampleRate: this.sampleRate,
        recognizerId,
      },
      [silence.buffer],
    );
  }

  private removeRecognizer() {
    if (this.prepared) {
      this.worker?.postMessage({ action: 'remove', recognizerId: String(this.session) });
      this.prepared = undefined;
    }
  }

  async start(lines: string[], ended: () => void) {
    this.prepare(lines);
    const session = this.session;
    const context = (this.context = new AudioContext({ sampleRate: this.sampleRate }));
    await Promise.all([context.resume(), context.audioWorklet.addModule('/voice/samples.js')]);
    if (session !== this.session) return false;
    const stream = await this.microphone.acquire();
    if (session !== this.session) {
      this.microphone.release(stream);
      return false;
    }
    this.stream = stream;
    stream.getAudioTracks()[0].onended = ended;
    const node = (this.node = new AudioWorkletNode(context, 'voice-samples'));
    const recognizerId = String(session);
    const sampleRate = context.sampleRate;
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
    this.removeRecognizer();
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
