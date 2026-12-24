import { Rect, dimensions } from './geometry';
export interface Settings {
  crop: Rect;
  width: number;
  height: number;
  angle: number;
  horizontal: boolean;
  vertical: boolean;
  format: string;
  quality: number;
}
export async function render(source: ImageBitmap, s: Settings, signal: AbortSignal): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = s.width;
  canvas.height = s.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error();
  if (s.format === 'jpeg') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, s.width, s.height);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(s.width / 2, s.height / 2);
  ctx.scale(s.horizontal ? -1 : 1, s.vertical ? -1 : 1);
  ctx.rotate((s.angle * Math.PI) / 180);
  const { x, y, width, height } = s.crop;
  const target = dimensions({ ...s.crop, width: s.width, height: s.height }, s.angle);
  ctx.drawImage(
    source,
    x,
    y,
    width,
    height,
    -target.width / 2,
    -target.height / 2,
    target.width,
    target.height,
  );
  if (s.format === 'avif') {
    const buffer = ctx.getImageData(0, 0, s.width, s.height).data.buffer;
    const worker = new Worker(new URL('./avif.worker', import.meta.url), { type: 'module' });
    try {
      return await new Promise<Blob>((resolve, reject) => {
        signal.onabort = () => reject();
        worker.onerror = () => reject();
        worker.onmessage = ({ data }) => (data ? resolve(data) : reject());
        worker.postMessage({ buffer, width: s.width, height: s.height, quality: s.quality }, [
          buffer,
        ]);
      });
    } finally {
      worker.terminate();
      signal.onabort = null;
    }
  }
  const type = 'image/' + s.format;
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob?.type === type ? resolve(blob) : reject()),
      type,
      s.quality / 100,
    ),
  );
}
