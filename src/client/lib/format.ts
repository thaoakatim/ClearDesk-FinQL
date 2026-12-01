const VND_NUMBER = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const TIME = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const DATE_TIME = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** 12000000 → "12.000.000đ" (vi-VN grouping). */
export function formatVnd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${VND_NUMBER.format(value)}đ`;
}

function parseDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatTime(iso: string | null | undefined): string {
  const date = parseDate(iso);
  return date ? TIME.format(date) : '—';
}

export function formatDateTime(iso: string | null | undefined): string {
  const date = parseDate(iso);
  return date ? DATE_TIME.format(date) : '—';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`;
}

/** Remaining time "mm:ss" until `iso`; "00:00" once passed. */
export function formatCountdown(iso: string, now: number): string {
  const target = parseDate(iso)?.getTime() ?? now;
  const seconds = Math.max(0, Math.floor((target - now) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
