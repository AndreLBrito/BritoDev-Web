// PCM 16-bit little-endian, interleaved in the source channel order.
export function encodeWave(channels: Float32Array[], rate: number) {
  const frames = channels[0].length;
  const stride = channels.length * 2;
  const size = frames * stride;
  const buffer = new ArrayBuffer(44 + size);
  const view = new DataView(buffer);
  const label = (offset: number, text: string) =>
    new Uint8Array(buffer, offset, text.length).set(new TextEncoder().encode(text));
  label(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  label(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * stride, true);
  view.setUint16(32, stride, true);
  view.setUint16(34, 16, true);
  label(36, 'data');
  view.setUint32(40, size, true);
  for (let c = 0; c < channels.length; c++) {
    const samples = channels[c];
    for (let f = 0; f < frames; f++) {
      const sample = Math.max(-1, Math.min(1, samples[f]));
      view.setInt16(
        44 + stride * f + c * 2,
        Math.round(sample * (sample < 0 ? 32768 : 32767)),
        true,
      );
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function exportWave(audio: Blob) {
  const context = new OfflineAudioContext(1, 1, 48000);
  const decoded = await context.decodeAudioData(await audio.arrayBuffer());
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) =>
    decoded.getChannelData(i),
  );
  return encodeWave(channels, decoded.sampleRate);
}
