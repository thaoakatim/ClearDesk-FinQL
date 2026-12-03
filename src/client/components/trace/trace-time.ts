// Relative on purpose: the trace modules are pure and loaded by the unit tests, whose tsconfig has no `@client/*` path.
import { formatTime } from '../../lib/format';

/**
 * Time words of the trace diagram, in the way a clerk says them: "0,8 giây", "2 phút 5 giây", "3 phút 12 giây".
 * Decimal comma, no milliseconds, no "00:03:12".
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** Below this a job is "dưới 0,1 giây": its duration is noise, not something to read. */
const NOISE_MS = 100;

/** 8 → "8", 8.5 → "8,5". */
function decimalComma(value: number): string {
  return String(value).replace('.', ',');
}

/**
 * A length of time in words:
 * - under 0,1 s: "dưới 0,1 giây";
 * - under 10 s: one decimal ("0,8 giây", "2 giây", "9,5 giây");
 * - under a minute: whole seconds ("12 giây");
 * - under an hour: "2 phút 5 giây", "3 phút" when the seconds are 0;
 * - an hour or more: "1 giờ 5 phút", "2 giờ" when the minutes are 0.
 * Anything that is not a finite number of milliseconds at or above 0 reads "0 giây".
 */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return '0 giây';
  if (ms < NOISE_MS) return 'dưới 0,1 giây';

  if (ms < 10 * SECOND) {
    const tenths = Math.round(ms / 100) / 10;
    return `${decimalComma(tenths)} giây`;
  }

  // Whole seconds from here on; rounding first keeps 59 600 ms from reading "60 giây".
  const totalSeconds = Math.round(ms / SECOND);
  if (totalSeconds < 60) return `${totalSeconds} giây`;

  if (totalSeconds < 3600) {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return seconds === 0 ? `${minutes} phút` : `${minutes} phút ${seconds} giây`;
  }

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.round((totalSeconds % 3600) / 60);
  if (minutes === 60) return `${hours + 1} giờ`;
  return minutes === 0 ? `${hours} giờ` : `${hours} giờ ${minutes} phút`;
}

/** The time of day of an instant, "10:02:11" (the viewer's own time zone). "—" when there is no instant. */
export function formatClock(iso: string | null | undefined): string {
  return formatTime(iso);
}

export { HOUR as ONE_HOUR_MS, MINUTE as ONE_MINUTE_MS, SECOND as ONE_SECOND_MS };

/** Milliseconds of an ISO instant, or null when it is missing or unreadable. */
export function toMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const value = Date.parse(iso);
  return Number.isNaN(value) ? null : value;
}

/** `to - from` in ms, never below 0; null when either side is unknown. */
export function span(from: number | null, to: number | null): number | null {
  return from === null || to === null ? null : Math.max(0, to - from);
}
