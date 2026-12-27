const WORD_START = 8;
const CONSECUTIVE = 9;

const startsWord = (text: string, i: number): boolean =>
  i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]!) || (/\p{Lu}/u.test(text[i]!) && /\p{Ll}/u.test(text[i - 1]!));

/**
 * How well `query` matches `text` when its letters only have to appear in order; null when they do
 * not. Initials and unbroken runs count most, and the shorter text wins a tie.
 */
export const fuzzyScore = (query: string, text: string): number | null => {
  const wanted = query.toLowerCase().replace(/\s+/g, '');
  // One letter at a time, because lowercasing a whole string can change its length.
  const letters = Array.from({ length: text.length }, (_, i) => text[i]!.toLowerCase());
  /** The best score with the previous letter of the query matched at each position. */
  let previous: number[] | null = null;
  for (const letter of wanted) {
    const current: number[] = new Array<number>(letters.length).fill(-Infinity);
    let bestBefore = previous ? -Infinity : 0;
    for (let i = 0; i < letters.length; i++) {
      if (letters[i] === letter) {
        const run = previous && i > 0 ? previous[i - 1]! + CONSECUTIVE : -Infinity;
        current[i] = Math.max(bestBefore, run) + 1 + (startsWord(text, i) ? WORD_START : 0);
      }
      if (previous) bestBefore = Math.max(bestBefore, previous[i]!);
    }
    previous = current;
  }
  const best = previous ? previous.reduce((a, b) => Math.max(a, b), -Infinity) : 0;
  return best === -Infinity ? null : best - text.length / 100;
};
