/**
 * Turns model text into the plain text the UI renders (`whitespace-pre-wrap`, no markdown renderer).
 * The system prompt already asks for plain text; this is the server-side guarantee.
 *
 *   'list'  Copilot answers: lines kept, bullets normalised to "- ", at most one blank line.
 *   'prose' Decision Brief summary and family draft: one paragraph, no bullets, no line breaks.
 *
 * Model-written "Nguồn:" lines are dropped in both modes: the server appends the real source.
 */

export type PlainTextMode = 'list' | 'prose';

const BULLET = /^\s*(?:[-*+•‣◦·▪●–—]|\d{1,2}[.)])\s+/;
const HEADING = /^\s{0,3}#{1,6}\s+/;
const BLOCKQUOTE = /^\s*(?:>\s?)+/;
const HORIZONTAL_RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const CODE_FENCE = /^\s*(?:```|~~~)/;
const SOURCE_LINE = /^\s*(?:nguồn|nguon|source)\s*:/i;
/** A line made only of markdown marker characters ("*", "|", "#", "> -") carries no content. */
const MARKERS_ONLY = /^[\s*_#>|~+•-]+$/;
const EMOJI = /\p{Extended_Pictographic}\uFE0F?/gu;

function stripInline(line: string): string {
  return (
    line
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/\*\*([^*]*)\*\*/g, '$1')
      .replace(/\*\*/g, '')
      .replace(/(^|[\s(])__(\S(?:[^_]*\S)?)__(?=[\s).,;:!?]|$)/g, '$1$2')
      .replace(/(^|[\s(])\*(\S(?:[^*]*\S)?)\*(?=[\s).,;:!?]|$)/g, '$1$2')
      .replace(/~~([^~]*)~~/g, '$1')
      .replace(/`/g, '')
      .replace(EMOJI, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim()
  );
}

/** A markdown table row → its cells joined by ", ". Any other line is returned unchanged. */
function flattenTableRow(line: string): string {
  if (!isTableRow(line)) return line;
  return line
    .trim()
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim())
    .filter((cell) => cell !== '')
    .join(', ');
}

/** stripInline until nothing changes ("***a***" needs two passes). Terminates: each pass only removes. */
function stripInlineFully(line: string): string {
  let current = line;
  for (let previous = ''; previous !== current; ) {
    previous = current;
    current = stripInline(current);
  }
  return current;
}

function isTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length >= 2 && trimmed.startsWith('|') && trimmed.endsWith('|');
}

/** Line-level markdown a cleaned line may still start with (revealed by removing inline markers). */
function hasLineMarkup(line: string): boolean {
  return (
    CODE_FENCE.test(line) ||
    HORIZONTAL_RULE.test(line) ||
    TABLE_SEPARATOR.test(line) ||
    BLOCKQUOTE.test(line) ||
    HEADING.test(line) ||
    BULLET.test(line) ||
    isTableRow(line) ||
    SOURCE_LINE.test(line)
  );
}

/**
 * One cleaned line, or null when the line carries no content (fence, rule, separator, source).
 * Removing inline markers can reveal line markup ("**> x**", "---**"), so the line is cleaned again
 * until it is stable; the output therefore never changes on a second normalizePlainText pass.
 */
function cleanLine(raw: string, depth = 0): { text: string; bullet: boolean } | null {
  if (CODE_FENCE.test(raw) || HORIZONTAL_RULE.test(raw) || TABLE_SEPARATOR.test(raw)) return null;
  let line = flattenTableRow(raw).replace(BLOCKQUOTE, '');
  if (HEADING.test(line)) line = line.replace(HEADING, '').replace(/\s#+\s*$/, '');
  const bullet = BULLET.test(line);
  if (bullet) line = line.replace(BULLET, '');
  line = stripInlineFully(line);
  if (SOURCE_LINE.test(line) || MARKERS_ONLY.test(line)) return null;
  if (depth < 8 && line !== '' && hasLineMarkup(line)) {
    const again = cleanLine(line, depth + 1);
    return again && { text: again.text, bullet: bullet || again.bullet };
  }
  return { text: line, bullet };
}

function endsWithPunctuation(text: string): boolean {
  return /[.!?…:;,]$/.test(text);
}

export function normalizePlainText(text: string, mode: PlainTextMode): string {
  const source = text
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-zA-Z][^<>]*>/g, '');

  const lines: Array<{ text: string; bullet: boolean } | 'BLANK'> = [];
  for (const raw of source.split('\n')) {
    if (raw.trim() === '') {
      lines.push('BLANK');
      continue;
    }
    const cleaned = cleanLine(raw);
    if (cleaned && cleaned.text !== '') lines.push(cleaned);
  }

  if (mode === 'prose') {
    const parts = lines.filter((l): l is { text: string; bullet: boolean } => l !== 'BLANK').map((l) => l.text);
    const joined = parts
      .map((part, i) => (i < parts.length - 1 && !endsWithPunctuation(part) ? `${part}.` : part))
      .join(' ');
    // Joining can pair inline markers that sat on different lines ("*a" + "b*"); strip them too.
    return stripInlineFully(joined);
  }

  const out: string[] = [];
  for (const line of lines) {
    if (line === 'BLANK') {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('');
      continue;
    }
    out.push(line.bullet ? `- ${line.text}` : line.text);
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}

/** Cuts text to `max` characters, ending with "…" when it was cut. */
export function capText(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
