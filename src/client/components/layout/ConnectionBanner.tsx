import { useEffect, useState, useSyncExternalStore } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { apiClient } from '@client/lib/api-client';
import { getConnectivityStatus, subscribeConnectivity } from '@client/lib/connectivity';

const HEALTH_POLL_MS = 3000;

/**
 * Offline / restart banner (F10). While the API is unreachable it polls GET /api/health; the first
 * answer flips connectivity back to online and the banner disappears by itself.
 */
export function ConnectionBanner() {
  const status = useSyncExternalStore(subscribeConnectivity, getConnectivityStatus);
  const [checkNonce, setCheckNonce] = useState(0);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (status === 'online') return undefined;
    let cancelled = false;
    let timer: number | null = null;

    const check = async () => {
      setChecking(true);
      await apiClient.checkHealth();
      setChecking(false);
      if (cancelled) return;
      // Still not online (unreachable, or inside the restart notice window): keep polling.
      if (getConnectivityStatus() !== 'online') {
        timer = window.setTimeout(() => void check(), HEALTH_POLL_MS);
      }
    };
    timer = window.setTimeout(() => void check(), checkNonce === 0 ? HEALTH_POLL_MS : 0);

    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [status, checkNonce]);

  if (status === 'online') return null;

  const restarting = status === 'restarting';
  // z-45 sits above page content and the bottom nav / action bar (z-40) but below the wizard's
  // 5px progress bar (z-50), which must stay visible while the banner is shown.
  return (
    <div
      role="status"
      className="type-caption sticky top-0 z-[45] flex flex-wrap items-center justify-between gap-2 border-b border-warning-border bg-warning-bg px-4 py-2 text-warning-text"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        {restarting ? (
          <RefreshCw aria-hidden="true" className="size-4 shrink-0 animate-spin text-warning-solid" />
        ) : (
          <WifiOff aria-hidden="true" className="size-4 shrink-0 text-warning-solid" />
        )}
        <span className="font-semibold">{restarting ? 'Máy chủ đang khởi động lại…' : 'Mất kết nối máy chủ'}</span>
        <span className="text-ink-secondary">
          {restarting
            ? 'Màn hình sẽ tự kết nối lại và cập nhật dữ liệu khi máy chủ sẵn sàng.'
            : `Đang tự kiểm tra lại mỗi ${HEALTH_POLL_MS / 1000} giây; thông báo này tự ẩn khi máy chủ hoạt động lại.`}
        </span>
      </div>
      <button
        type="button"
        disabled={checking}
        onClick={() => setCheckNonce((n) => n + 1)}
        className="transition-momo min-h-8 rounded-[10px] border border-warning-border bg-surface px-3 py-1 font-semibold text-warning-text hover:bg-warning-border/40 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {checking ? 'Đang kiểm tra…' : 'Thử kết nối ngay'}
      </button>
    </div>
  );
}
