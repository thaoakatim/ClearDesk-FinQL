import { ShieldAlert } from 'lucide-react';
import { blockersOf, describeApiError, errorCodesOf, fieldErrorsOf, type ApiError } from '@client/lib/api-error';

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
      className={`rounded-lg border p-2.5 text-xs space-y-1.5 ${
        warning ? 'border-amber-600/60 bg-amber-950/40 text-amber-100' : 'border-rose-700/60 bg-rose-950/50 text-rose-100'
      }`}
    >
      <div className="flex items-start gap-1.5">
        <ShieldAlert className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${warning ? 'text-amber-300' : 'text-rose-300'}`} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold">{text.title}</span>
            <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px]">{error.code}</code>
            {error.status > 0 && <span className="font-mono text-[10px] opacity-70">HTTP {error.status}</span>}
          </div>
          <p className="whitespace-pre-wrap break-words">{text.message}</p>
          {codes.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {codes.map((code) => (
                <code key={code} className="rounded border border-rose-600/50 bg-rose-950 px-1.5 py-0.5 font-mono text-[10px] text-rose-200">
                  {code}
                </code>
              ))}
            </div>
          )}
          {blockers.length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
          {fieldErrors.length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5 font-mono text-[10px]">
              {fieldErrors.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded border border-current/40 px-2 py-0.5 text-[11px] font-medium hover:bg-white/5"
        >
          Thử lại
        </button>
      )}
    </div>
  );
}
