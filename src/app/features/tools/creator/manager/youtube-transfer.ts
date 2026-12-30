export interface Transfer {
  location?: string;
  uncertain?: boolean;
}
export async function transfer(
  video: Blob,
  put: (headers: Record<string, string>, body?: Blob) => Promise<Response>,
  progress: (n: number) => void,
  resume: boolean,
  wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  const size = video.size;
  const chunk = 4 * 1024 * 1024;
  let offset = 0,
    probe = resume,
    retries = 0;
  if (!size) throw Error('empty');
  while (true) {
    const end = Math.min(offset + chunk, size);
    let res: Response | undefined;
    try {
      res = probe
        ? await put({ 'Content-Range': 'bytes */' + size })
        : await put(
            {
              'Content-Range': 'bytes ' + offset + '-' + (end - 1) + '/' + size,
              'Content-Type': video.type || 'application/octet-stream',
            },
            video.slice(offset, end),
          );
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    if (res?.status === 202 || res?.status === 308) {
      const range = res.headers.get('Range');
      const match = range?.match(/^bytes=0-(\d+)$/i);
      if (range && !match) throw Error('Range');
      const next = match ? Number(match[1]) + 1 : 0;
      if (next >= size || next < offset || (!probe && next > end)) throw Error('Range');
      if (next > offset || probe) {
        if (next > offset) retries = 0;
        offset = next;
        probe = false;
        progress(Math.floor((100 * offset) / size));
        continue;
      }
    } else if (res?.ok) {
      progress(100);
      return res;
    } else if (res && ![429, 500, 502, 503, 504].includes(res.status))
      throw Error(String(res.status));
    if (++retries > 3) throw Error('Upload interrupted');
    const delay = Number(res?.headers.get('Retry-After')) || 0;
    if (delay > 60) throw Error('Retry-After');
    await wait(Math.max(delay, 2 ** (retries - 1)) * 1000);
    probe = true;
  }
}
