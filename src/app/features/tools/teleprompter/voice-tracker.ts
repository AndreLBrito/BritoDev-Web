function normalize(word: string) {
  return word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]/g, '');
}

export function grammar(lines: string[]) {
  const phrases = lines
    .map((line) =>
      line
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim(),
    )
    .filter(Boolean);
  return JSON.stringify([...new Set(phrases), '[unk]']);
}

// Vosk sends the entire partial utterance repeatedly, then a final revision.
export class VoiceTracker {
  private previous: string[] = [];
  private readonly words: string[] = [];
  private readonly starts: number[] = [];
  private unmatched = '';
  private cursor = 0;
  private line = 0;
  constructor(lines: string[]) {
    for (const line of lines) {
      this.starts.push(this.words.length);
      this.words.push(...line.split(' ').map(normalize));
    }
  }

  seek(index: number) {
    this.line = index;
    this.cursor = this.starts[index];
    this.previous = [];
    this.unmatched = '';
  }
  resume() {
    this.previous = [];
    this.unmatched = '';
  }
  accept(text: string, final: boolean) {
    const spoken = text.split(/\s+/).map(normalize).filter(Boolean);
    let same = 0;
    while (same < spoken.length && spoken[same] === this.previous[same]) same++;
    if (same < this.previous.length) this.unmatched = '';
    this.previous = final ? [] : spoken;
    for (const word of spoken.slice(same)) {
      const previous = this.unmatched;
      this.unmatched = '';
      if (word === 'unk') continue;
      while (this.words[this.cursor] === '') this.cursor++;
      if (this.words[this.cursor] === word) {
        this.cursor++;
        continue;
      }
      // A single short word is ambiguous. A consecutive pair can confirm a
      // missed word or recover from a longer gap, even across partial results.
      if (previous && this.matchPair(previous, word)) continue;
      if (word === this.words[this.cursor - 1]) continue;
      if (word.length >= 3) {
        const offset = this.words.slice(this.cursor + 1, this.cursor + 4).indexOf(word);
        if (offset >= 0) {
          this.cursor += offset + 2;
          continue;
        }
      }
      this.unmatched = word;
    }
    while (this.words[this.cursor] === '') this.cursor++;
    while (this.line + 1 < this.starts.length && this.cursor >= this.starts[this.line + 1])
      this.line++;
    return {
      line: this.line,
      word: this.cursor - this.starts[this.line],
      finished: this.cursor >= this.words.length,
    };
  }

  private matchPair(first: string, second: string): boolean {
    const distance = first.length + second.length < 5 ? 1 : 7;
    for (let i = this.cursor + 1; i <= this.cursor + distance; i++) {
      if (this.words[i] === first && this.words[i + 1] === second) {
        this.cursor = i + 2;
        return true;
      }
    }
    return false;
  }
}
