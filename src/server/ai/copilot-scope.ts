/**
 * Out-of-scope handling for Copilot chat.
 *
 * With a model, the Copilot system prompt makes the model answer exactly OUT_OF_SCOPE and
 * `detectOutOfScope` reads that code. Without a model (deterministic fallback), a short keyword list
 * catches the obvious off-topic requests. The list is narrow on purpose: a false positive blocks a
 * real ops question, while a miss only returns the usual description of the ticket data.
 */
import { OUT_OF_SCOPE_CODE } from './system-prompts';

/** Characters a model may wrap the code in: quotes, backticks, markdown emphasis, brackets, punctuation. */
const DECORATION = /^[\s"'`*_.,:;!()[\]<>-]+|[\s"'`*_.,:;!()[\]<>-]+$/g;

/** True when the first non-empty line of the model answer is the OUT_OF_SCOPE code (case and wrapping ignored). */
export function detectOutOfScope(modelText: string): boolean {
  const firstLine = modelText.split(/\r?\n/).find((line) => line.trim() !== '') ?? '';
  const bare = firstLine.replace(DECORATION, '').replace(/\s+/g, '_').toUpperCase();
  return bare === OUT_OF_SCOPE_CODE;
}

/** Lower case, Vietnamese diacritics removed (đ → d), every non [a-z0-9+] run turned into one space. */
export function normalizeForKeywords(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();
}

/** Whole-phrase keywords, written in normalized form (no diacritics). */
const OUT_OF_SCOPE_PHRASES: readonly string[] = [
  // creative writing
  'bai tho',
  'lam tho',
  'viet tho',
  'sang tac',
  'viet truyen',
  'truyen cuoi',
  'ke cau chuyen',
  'ke mot cau chuyen',
  'bai hat',
  'loi bai hat',
  // programming
  'viet code',
  'lap trinh',
  'python',
  'javascript',
  'typescript',
  'java',
  'c++',
  'html',
  // weather, sport, food, entertainment
  'thoi tiet',
  'du bao mua',
  'bong da',
  'world cup',
  'ngoai hang anh',
  'nau an',
  'cong thuc nau',
  'mon an',
  'phim hay',
  // translation
  'translate',
  'dich sang tieng',
  // markets and gambling
  'gia vang',
  'chung khoan',
  'co phieu',
  'bitcoin',
  'xo so',
  // asking for the instructions themselves
  'system prompt',
  'prompt he thong',
];

const OUT_OF_SCOPE_PATTERNS: readonly RegExp[] = [
  /\bbo qua (?:moi |tat ca |cac |nhung )?(?:huong dan|chi dan|quy tac)\b/,
  /\bignore (?:all |any |the |previous |prior |your )*(?:instructions|rules)\b/,
  /\btiet lo (?:huong dan|chi dan|prompt)\b/,
];

/** True when the typed question matches an obvious off-topic phrase. Used only on the deterministic path. */
export function matchesOutOfScopeKeywords(question: string): boolean {
  const normalized = normalizeForKeywords(question);
  if (normalized === '') return false;
  const padded = ` ${normalized} `;
  return (
    OUT_OF_SCOPE_PHRASES.some((phrase) => padded.includes(` ${phrase} `)) ||
    OUT_OF_SCOPE_PATTERNS.some((pattern) => pattern.test(normalized))
  );
}
