import { ShieldAlert } from 'lucide-react';
import { blockersOf, describeApiError, errorCodesOf, fieldErrorsOf, type ApiError } from '@client/lib/api-error';
import { Button } from '@client/components/ui';
import { cx } from '@client/lib/cx';

/** Inline API error box: Vietnamese title + message, the machine code and the useful details. */
export function ErrorNotice({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  const text = describeApiError(error);
  const codes = errorCodesOf(error);
  const blockers = blockersOf(error);
  const fieldErrors = fieldErrorsOf(error);
  const warning = error.status === 429;

  return (
    <div
      role="alert"
      className={cx(
        'type-caption space-y-2 rounded-xl border p-3',
        warning ? 'border-warning-border bg-warning-bg text-warning-text' : 'border-danger-border bg-danger-bg text-danger-text',
      )}
    >
      <div className="flex items-start gap-2">
        <ShieldAlert className={cx('mt-0.5 h-4 w-4 shrink-0', warning ? 'text-warning-solid' : 'text-danger-solid')} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold">{text.title}</span>
            <code className="rounded bg-surface/70 px-1.5 py-0.5 font-mono text-[11px]">{error.code}</code>
            {error.status > 0 && <span className="font-mono text-[11px] opacity-70">HTTP {error.status}</span>}
          </div>
          <p className="whitespace-pre-wrap break-words">{text.message}</p>
          {codes.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {codes.map((code) => (
                <code
                  key={code}
                  className={cx(
                    'rounded border bg-surface px-1.5 py-0.5 font-mono text-[11px]',
                    warning ? 'border-warning-border' : 'border-danger-border',
                  )}
                >
                  {code}
                </code>
              ))}
            </div>
          )}
          {blockers.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
          {fieldErrors.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 font-mono text-[11px]">
              {fieldErrors.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Thử lại
        </Button>
      )}
    </div>
  );
}
