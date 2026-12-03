import { useSyncExternalStore } from 'react';
import { CheckCircle2, CircleAlert, Info, TriangleAlert, X } from 'lucide-react';
import { dismissToast, getToastsSnapshot, subscribeToasts, type ToastTone } from '@client/lib/toast-store';

/** White card, semantic 4px left accent and icon color per tone. */
const TONE_STYLES: Record<ToastTone, { accent: string; iconColor: string; icon: typeof Info }> = {
  error: { accent: 'border-l-danger-solid', iconColor: 'text-danger-solid', icon: CircleAlert },
  warning: { accent: 'border-l-warning-solid', iconColor: 'text-warning-solid', icon: TriangleAlert },
  success: { accent: 'border-l-success-solid', iconColor: 'text-success-solid', icon: CheckCircle2 },
  info: { accent: 'border-l-info-solid', iconColor: 'text-info-solid', icon: Info },
};

/**
 * Toasts sit at least 92px above the bottom edge (+ safe area) so they never cover the Hub bottom
 * navigation (68px) or the wizard action bar. z-70 keeps them above overlays (z-60).
 */
export function ToastViewport() {
  const toasts = useSyncExternalStore(subscribeToasts, getToastsSnapshot);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-[calc(100px+env(safe-area-inset-bottom,0px))] z-[70] flex flex-col gap-2 md:right-6 md:left-auto md:w-[360px]"
    >
      {toasts.map((toast) => {
        const tone = TONE_STYLES[toast.tone];
        const Icon = tone.icon;
        return (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto animate-momo-slide-up rounded-tile border border-l-4 border-line bg-surface p-3 text-ink shadow-modal ${tone.accent}`}
          >
            <div className="flex items-start gap-2">
              <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${tone.iconColor}`} />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="type-card-label">{toast.title}</span>
                  {toast.code && (
                    <code className="rounded-md bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                      {toast.code}
                    </code>
                  )}
                </div>
                {toast.message && <p className="type-caption break-words text-ink-secondary">{toast.message}</p>}
              </div>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() => dismissToast(toast.id)}
                className="transition-momo flex size-7 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-canvas hover:text-ink"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
