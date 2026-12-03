/**
 * Small text helpers of the trace modules: building sentences out of the plain-Vietnamese names of cards.
 * Pure strings, no React, no DOM.
 */

/** First words that start with a capital because they are names, not because they open a sentence. */
const KEEP_CAPITAL: ReadonlySet<string> = new Set(['Risk', 'Hội', 'Nova', 'Gemini', 'NAPAS', 'MoMo']);

/**
 * The text with its first letter in lower case, for a name put in the middle of a sentence ("Khóa ví cũ" → "khóa ví cũ").
 * A first word that is an acronym ("HTKH", "OCR", "AI"), a mixed-case name ("FinQL") or a proper name ("Risk") keeps its
 * capitals.
 */
export function lowerFirst(text: string): string {
  const first = text.split(/\s+/, 1)[0] ?? '';
  if (first === '' || KEEP_CAPITAL.has(first)) return text;
  // Only a word that has a single capital, the first letter, is lowered.
  if (!/^\p{Lu}[^\p{Lu}]*$/u.test(first)) return text;
  return text.charAt(0).toLocaleLowerCase('vi') + text.slice(1);
}

/** The text with a full stop at the end, unless it already ends with one (or with ! or ?). Empty stays empty. */
export function sentence(text: string): string {
  const trimmed = text.trim();
  return trimmed === '' || /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** Several parts as one run of sentences; an empty part is left out. */
export function joinSentences(...parts: string[]): string {
  return parts.map(sentence).filter((p) => p !== '').join(' ');
}

/** "A. B. C." → ["A.", "B.", "C."]. Splits only where a capital letter (Vietnamese letters included) follows. */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=\p{Lu})/u)
    .map((s) => s.trim())
    .filter((s) => s !== '');
}
