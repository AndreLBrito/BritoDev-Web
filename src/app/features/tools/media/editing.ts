export interface Range {
  silence?: boolean;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  start: number;
  end: number;
}
export interface Cue extends Range {
  review?: boolean;
  text: string;
}
export const audio = ['mp3', 'wav', 'ogg', 'aac', 'flac'];
export const video = ['mp4', 'webm', 'mov', 'mkv'];
export const types: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  aac: 'audio/aac',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  gif: 'image/gif',
};
export function selection(duration: number, start: number, end: number, remove: boolean) {
  if (!(start >= 0 && end > start && end <= duration)) return [];
  return remove
    ? [
        { start: 0, end: start },
        { start: end, end: duration },
      ].filter((r) => r.end > r.start)
    : [{ start, end }];
}
// Analyze 20 ms windows and retain 100 ms around speech.
export function audible(samples: Int16Array, ranges: Range[], db: number, pause: number) {
  const result: Range[] = [];
  const threshold = 32768 * 10 ** (db / 20);
  for (const range of ranges) {
    if (range.silence) {
      result.push(range);
      continue;
    }
    let start = range.start,
      quiet = -1;
    for (let i = Math.round(start * 16000); i < range.end * 16000; i += 320) {
      let power = 0;
      for (let j = i; j < Math.min(samples.length, i + 320); j++) power += samples[j] ** 2;
      const t = i / 16000;
      if (Math.sqrt(power / 320) < threshold) {
        if (quiet < 0) quiet = t;
        continue;
      }
      if (quiet >= 0 && t - quiet >= pause) {
        if (quiet > start) result.push({ ...range, start, end: quiet + 0.1 });
        start = t - 0.1;
      }
      quiet = -1;
    }
    const end =
      quiet >= 0 && (range.end - quiet >= pause || quiet === start)
        ? quiet + (quiet > start ? 0.1 : 0)
        : range.end;
    if (end > start) result.push({ ...range, start, end });
  }
  return result;
}
export function fades(c: Range) {
  const length = c.end - c.start;
  const enter = c.fadeIn ?? 0,
    exit = c.fadeOut ?? 0;
  const scale = Math.min(1, length / (enter + exit || length));
  return { enter: enter * scale, exit: exit * scale };
}
function fadeFilters(c: Range) {
  const { enter, exit } = fades(c);
  return (
    (enter ? ',afade=t=in:d=' + enter.toFixed(6) : '') +
    (exit
      ? ',afade=t=out:st=' +
        Math.max(0, c.end - c.start - exit).toFixed(6) +
        ':d=' +
        exit.toFixed(6)
      : '')
  );
}
export function command(
  format: string,
  ranges: Range[],
  hasAudio: boolean,
  gain: number,
  normalize: boolean,
  width: number,
  fps: number,
) {
  const gif = format === 'gif',
    sound = audio.includes(format);
  const args: string[] = [];
  // Use identical 30 fps boundaries for video frames and 48 kHz audio blocks.
  const aligned = !sound && !gif;
  const units = aligned ? 30 : 100;
  const select = ranges
    .map(
      (r) => 'gte(n,' + Math.round(r.start * units) + ')*lt(n,' + Math.round(r.end * units) + ')',
    )
    .join('+');
  const filters = ["select='" + select + "'"];
  if (gif)
    filters.splice(
      0,
      1,
      'fps=' + fps,
      "select='" + ranges.map((r) => 'gte(t,' + r.start + ')*lt(t,' + r.end + ')').join('+') + "'",
    );
  else filters.unshift('fps=30');
  filters.push(
    'setpts=N/(' + (gif ? fps : 30) + '*TB)',
    gif ? 'scale=' + width + ':-2' : 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
  );
  if (!sound) {
    args.push('-map', '0:v:0', '-vf', filters.join(','));
    if (gif) args.push('-an', '-loop', '0');
    else
      args.push(
        '-pix_fmt',
        'yuv420p',
        '-threads',
        '1',
        ...(format === 'webm'
          ? ['-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8']
          : ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23']),
      );
  }
  if (!gif && (hasAudio || sound)) {
    const af = [
      'aresample=48000',
      'asetnsamples=n=' + 48000 / units + ':p=0',
      "aselect='" + select + "'",
      'asetpts=N/SR/TB',
    ];
    if (normalize) af.push('loudnorm=I=-16:TP=-1.5:LRA=11', 'aresample=48000');
    if (gain) af.push('volume=' + gain + 'dB', 'alimiter=level=false');
    // A select filter preserves source order. Concatenate trimmed branches for rearranged clips.
    if (
      sound &&
      ranges.length === 1 &&
      !ranges[0].silence &&
      !ranges[0].volume &&
      !ranges[0].fadeIn &&
      !ranges[0].fadeOut
    ) {
      const { start, end } = ranges[0];
      args.push(
        '-map',
        '0:a:0',
        '-af',
        [
          'asetpts=PTS-STARTPTS',
          'atrim=start=' + start.toFixed(6) + ':end=' + end.toFixed(6),
          'asetpts=PTS-STARTPTS',
          'aresample=48000',
          ...af.slice(4),
        ].join(','),
      );
    } else if (
      sound &&
      (ranges.length <= 32 ||
        ranges.some((r) => r.silence || r.volume || r.fadeIn || r.fadeOut) ||
        ranges.some((r, i) => i > 0 && r.start < ranges[i - 1].end))
    ) {
      const count = ranges.filter((r) => !r.silence).length;
      const inputs = Array.from({ length: count }, (_, i) => '[src' + i + ']').join('');
      let source = 0;
      const cuts = ranges.map((r, i) => {
        const filter = r.silence
          ? 'anullsrc=r=48000:cl=stereo,atrim=duration=' + (r.end - r.start).toFixed(6)
          : '[src' +
            source++ +
            ']atrim=start=' +
            r.start.toFixed(6) +
            ':end=' +
            r.end.toFixed(6) +
            (r.volume ? ',volume=' + r.volume + 'dB' : '');
        return filter + ',asetpts=PTS-STARTPTS' + fadeFilters(r) + '[part' + i + ']';
      });
      const parts = ranges.map((_, i) => '[part' + i + ']').join('');
      const chain = [
        ...(count
          ? [
              '[0:a:0]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,asplit=' +
                count +
                inputs,
            ]
          : []),
        ...cuts,
        parts +
          'concat=n=' +
          ranges.length +
          ':v=0:a=1,' +
          ['aresample=48000', ...af.slice(4)].join(',') +
          '[mix]',
      ];
      args.push('-filter_complex', chain.join(';'), '-map', '[mix]');
    } else args.push('-map', '0:a:0', '-af', af.join(','));
    args.push(
      '-ac',
      '2',
      '-c:a',
      (
        {
          mp3: 'libmp3lame',
          wav: 'pcm_s16le',
          ogg: 'libvorbis',
          flac: 'flac',
          webm: 'libvorbis',
        } as Record<string, string>
      )[format] ?? 'aac',
    );
  }
  return args;
}
export function stamp(time: number, vtt = true) {
  const n = Math.round(time * 1000),
    pad = (x: number) => String(Math.floor(x)).padStart(2, '0');
  return (
    pad(n / 3600000) +
    ':' +
    pad((n / 60000) % 60) +
    ':' +
    pad((n / 1000) % 60) +
    (vtt ? '.' : ',') +
    String(n % 1000).padStart(3, '0')
  );
}
export function captionIssue(items: Cue[], format: string) {
  let previous = 0;
  for (const [index, c] of items.entries()) {
    if (!c.text.trim()) return { index, key: 'cueEmpty', field: 'textarea' } as const;
    if (format === 'txt') continue;
    const start = Math.round(c.start * 1000),
      end = Math.round(c.end * 1000);
    if (!Number.isSafeInteger(start) || c.start < 0)
      return { index, key: 'cueStart', field: 'input' } as const;
    if (!Number.isSafeInteger(end) || end <= start)
      return { index, key: 'cueEnd', field: 'label:last-of-type input' } as const;
    if (start < previous) return { index, key: 'cueOverlap', field: 'input' } as const;
    previous = end;
  }
  return null;
}
export function captions(cues: Cue[], format: string) {
  if (format === 'txt') return cues.map((c) => c.text.trim()).join('\n');
  const vtt = format === 'vtt';
  return (
    (vtt ? 'WEBVTT\n\n' : '') +
    cues
      .map(
        (c, i) =>
          (vtt ? '' : i + 1 + '\n') +
          stamp(c.start, vtt) +
          ' --> ' +
          stamp(c.end, vtt) +
          '\n' +
          c.text.trim(),
      )
      .join('\n\n') +
    '\n'
  );
}
