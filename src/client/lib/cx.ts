/** Falsy values are dropped, so callers can write `cx('a', cond && 'b')`. */
export type ClassValue = string | number | false | null | undefined;

/** Joins class names with single spaces. No Tailwind conflict resolution: pass one class per concern. */
export function cx(...parts: ClassValue[]): string {
  return parts.filter((part): part is string | number => part !== false && part != null && part !== '').join(' ');
}
