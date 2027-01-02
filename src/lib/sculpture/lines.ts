/** Longest line of the chrome lettering; longer titles end in "…". */
const MAX = 18;

const cut = (s: string) => (s.length > MAX ? `${s.slice(0, MAX - 1).trimEnd()}…` : s);

/** A title in two lines of about the same length; the second is empty for a single word. */
export function titleLines(title: string): [string, string] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  let best: [string, string] = [words.join(" "), ""];
  let width = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const w = Math.max(a.length, b.length);
    if (w < width) {
      width = w;
      best = [a, b];
    }
  }
  return [cut(best[0]), cut(best[1])];
}
