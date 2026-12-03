import { useEffect, useRef, useState } from 'react';
import { ScrollText, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AuditLog } from '@shared/types';
import { Card, Pill } from '@client/components/ui';
import { auditActorName, describeAuditEntry } from '@client/lib/copy/audit-sentences';
import type { StatusTone } from '@client/lib/copy/status-labels';
import { cx } from '@client/lib/cx';
import { formatDateTime, formatTime } from '@client/lib/format';
import { useAuditVerdict } from '@client/lib/use-audit-verdict';
import { AUDIT_LOG_LABEL, describeIntegrity, olderRowsText, sealPrefix, visibleAuditRows } from './activity-log-logic';

/** Left accent and tint of a row, by the tone of its sentence. */
const ROW_TONE_CLASS: Readonly<Record<StatusTone, string>> = {
  danger: 'border-danger-border border-l-[3px] border-l-danger-solid bg-danger-bg',
  warning: 'border-warning-border border-l-[3px] border-l-warning-solid bg-warning-bg',
  success: 'border-success-border border-l-[3px] border-l-success-solid bg-success-bg',
  info: 'border-info-border border-l-[3px] border-l-info-solid bg-info-bg',
  brand: 'border-momo-pink-minus1 border-l-[3px] border-l-momo-pink-plus2 bg-momo-pink-minus2',
  // The same 3px left edge as the other tones, so the text of every row starts at the same place.
  neutral: 'border-line border-l-[3px] border-l-line-strong bg-subtle',
};

const TOGGLE_CLASS = cx(
  'inline-flex h-7 items-center rounded-lg border border-line-strong bg-surface px-2.5 text-[11px] font-semibold text-ink-secondary transition-momo',
  'hover:border-ink-disabled hover:bg-subtle hover:text-ink',
  'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
  'aria-pressed:border-momo-pink-minus1 aria-pressed:bg-momo-pink-minus2 aria-pressed:text-momo-pink-plus2',
);

export interface ActivityLogProps {
  /** Rows of one ticket, oldest first (the order the server sends them). */
  logs: readonly AuditLog[];
  /** Show only the newest N rows, with "Xem N dòng trước đó" for the rest. */
  limit?: number;
  /** Tighter rows and a shorter frame, for a narrow pane. */
  compact?: boolean;
  className?: string;
}

/**
 * "Audit log": what happened on a ticket, one plain sentence per row (time, who, what). A chip says whether the log is
 * intact, with one sentence on why that matters. The action code and the first 8 characters of each seal show only after
 * "Xem mã kiểm toán". A list that is longer than its frame (18rem, or 14rem when `compact`) scrolls inside the frame, so
 * the block never makes a `StepPane` or a drawer grow without end; the frame follows the newest row while rows arrive,
 * unless the person has scrolled up to read. With a `limit`, the newest N rows are shown in full until the person asks
 * for the earlier ones.
 */
export function ActivityLog({ logs, limit, compact = false, className }: ActivityLogProps) {
  const [showCodes, setShowCodes] = useState(false);
  const [showEarlier, setShowEarlier] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const followNewest = useRef(true);

  const view = visibleAuditRows(logs, limit, showEarlier);
  const serverVerdict = useAuditVerdict(logs.length);
  const integrity = describeIntegrity(logs, serverVerdict);
  // A log cut down to its newest N rows shows all N in full; the frame only caps the height of a longer list.
  const cutToLimit = view.collapsible && !showEarlier;

  useEffect(() => {
    const frame = frameRef.current;
    if (frame && followNewest.current) frame.scrollTop = frame.scrollHeight;
  }, [view.rows.length, showCodes]);

  const onScroll = () => {
    const frame = frameRef.current;
    if (frame) followNewest.current = frame.scrollHeight - frame.scrollTop - frame.clientHeight < 24;
  };

  return (
    <Card
      as="section"
      aria-label={AUDIT_LOG_LABEL}
      padding={compact ? 'sm' : 'md'}
      className={cx('flex min-h-0 flex-col', compact ? 'gap-2' : 'gap-2.5', className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="type-card-label flex items-center gap-1.5 text-ink">
          <ScrollText aria-hidden="true" className="size-4 text-momo-pink-plus2" />
          {AUDIT_LOG_LABEL}
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {logs.length > 0 && (
            <Pill tone="brand" className="tabular-nums">
              {logs.length} dòng
            </Pill>
          )}
          {integrity.chip !== '' && (
            <Pill
              tone={integrity.tone}
              icon={
                integrity.state === 'INTACT' ? (
                  <ShieldCheck aria-hidden="true" className="size-3" />
                ) : (
                  <ShieldAlert aria-hidden="true" className="size-3" />
                )
              }
            >
              {integrity.chip}
            </Pill>
          )}
        </div>
      </div>

      <p className="type-caption text-ink-muted">{integrity.sentence}</p>

      {logs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {view.collapsible ? (
            <button type="button" className={TOGGLE_CLASS} aria-expanded={showEarlier} onClick={() => setShowEarlier((v) => !v)}>
              {showEarlier ? 'Chỉ xem các dòng gần nhất' : olderRowsText(view.hiddenCount)}
            </button>
          ) : (
            <span />
          )}
          <button type="button" className={TOGGLE_CLASS} aria-pressed={showCodes} onClick={() => setShowCodes((v) => !v)}>
            {showCodes ? 'Ẩn mã kiểm toán' : 'Xem mã kiểm toán'}
          </button>
        </div>
      )}

      {logs.length > 0 && (
        <div
          ref={frameRef}
          onScroll={onScroll}
          className={cx('min-h-0 overflow-y-auto overscroll-contain', !cutToLimit && (compact ? 'max-h-56' : 'max-h-72'))}
        >
          <ol className="space-y-1.5">
            {view.rows.map((log) => {
              const sentence = describeAuditEntry(log);
              return (
                <li
                  key={log.audit_id}
                  className={cx(
                    'type-caption grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 rounded-xl border',
                    compact ? 'px-2.5 py-1.5' : 'px-3 py-2',
                    ROW_TONE_CLASS[sentence.tone],
                  )}
                >
                  <time dateTime={log.created_at} title={formatDateTime(log.created_at)} className="tabular-nums text-ink-muted">
                    {formatTime(log.created_at)}
                  </time>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-ink">
                      <span className="font-semibold">{auditActorName(log)}</span> · {sentence.title}
                    </p>
                    <p className="break-words text-ink-secondary">{sentence.detail}</p>
                    {showCodes && (
                      <p className="break-all font-mono text-[11px] text-ink-muted">
                        Mã hành động: {log.action} · Dấu xác thực: {sealPrefix(log.entry_hash)}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Card>
  );
}
