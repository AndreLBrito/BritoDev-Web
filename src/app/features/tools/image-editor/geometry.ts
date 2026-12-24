export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export function selection(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}
export function dimensions(rect: Rect, angle: number) {
  const { width, height } = rect;
  return angle % 180 ? { width: height, height: width } : { width, height };
}
export function validSize(width: number, height: number) {
  return (
    [width, height].every((v) => Number.isInteger(v) && v > 0 && v <= 16384) &&
    width * height <= 24000000
  );
}
