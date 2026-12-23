export function splitScript(text: string): string[] {
  const passages: string[] = [];
  for (const sentence of text.trim().split(/\n+|(?<=[.!?…])\s+/u)) {
    const words = sentence.trim().split(/\s+/u).filter(Boolean);
    let start = 0;
    while (words.length - start > 12) {
      let end = start + Math.min(11, Math.ceil((words.length - start) / 2));
      let fallback = end;
      for (let j = end; j >= start + 5; j--) {
        if (/[,;:]$/.test(words[j - 1])) {
          fallback = j;
          break;
        }
        if (
          fallback === end &&
          /^(e|mas|que|quando|para|and|but|when|y|pero|cuando)$/i.test(words[j])
        ) {
          fallback = j;
        }
      }
      end = fallback;
      passages.push(words.slice(start, end).join(' '));
      start = end;
    }
    if (start < words.length) passages.push(words.slice(start).join(' '));
  }
  return passages;
}
export function duration(text: string, speed: number): number {
  return Math.max(
    1.2,
    (text.split(' ').length * 60) / speed + (/[.!?…]$/.test(text) ? 0.48 : 0.17),
  );
}
