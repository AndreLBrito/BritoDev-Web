class VoiceSamples extends AudioWorkletProcessor {
  buffer = new Float32Array(800);
  offset = 0;
  process(inputs) {
    const input = inputs[0]?.[0];
    if (input)
      for (const sample of input) {
        this.buffer[this.offset++] = sample * 32768;
        if (this.offset === this.buffer.length) {
          this.port.postMessage(this.buffer, [this.buffer.buffer]);
          this.buffer = new Float32Array(800);
          this.offset = 0;
        }
      }
    return true;
  }
}
registerProcessor('voice-samples', VoiceSamples);
