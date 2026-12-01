import { useSyncExternalStore } from 'react';
import { CheckCircle2, CircleAlert, Info, TriangleAlert, X } from 'lucide-react';
import { dismissToast, getToastsSnapshot, subscribeToasts, type ToastTone } from '@client/lib/toast-store';

const TONE_STYLES: Record<ToastTone, { box: string; icon: typeof Info }> = {
  error: { box: 'border-rose-700/70 bg-rose-950/95 text-rose-100', icon: CircleAlert },
  warning: { box: 'border-amber-600/70 bg-amber-950/95 text-amber-100', icon: TriangleAlert },
  success: { box: 'border-emerald-700/70 bg-emerald-950/95 text-emerald-100', icon: CheckCircle2 },
  info: { box: 'border-slate-600 bg-slate-900/95 text-slate-100', icon: Info },
};

export function ToastViewport() {
  const toasts = useSyncExternalStore(subscribeToasts, getToastsSnapshot);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {toasts.map((toast) => {
        const tone = TONE_STYLES[toast.tone];
        const Icon = tone.icon;
        return (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto rounded-lg border p-3 text-xs shadow-xl backdrop-blur ${tone.box}`}
          >
            <div className="flex items-start gap-2">
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold">{toast.title}</span>
                  {toast.code && (
                    <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px]">{toast.code}</code>
                  )}
                </div>
                {toast.message && <p className="break-words opacity-90">{toast.message}</p>}
              </div>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() => dismissToast(toast.id)}
                className="rounded p-0.5 opacity-70 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
