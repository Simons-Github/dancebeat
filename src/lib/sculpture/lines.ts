/** Longest line of the big title; longer ones end in "…". */
const MAX = 18;

const cut = (s: string) => (s.length > MAX ? `${s.slice(0, MAX - 1).trimEnd()}…` : s);

/** Fills lines of at most `width` letters, word by word. */
function wrap(words: readonly string[], width: number): string[] {
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= width)
      lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** A title in at most `most` lines, the longest of them as short as possible. */
export function titleLines(title: string, most: number): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  let width = Math.max(0, ...words.map((w) => w.length));
  let lines = wrap(words, width);
  while (lines.length > most) lines = wrap(words, ++width);
  return lines.map(cut);
}
