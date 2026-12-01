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
  return (
    <div
      role="status"
      className={`sticky top-0 z-40 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs ${
        restarting ? 'border-amber-700/60 bg-amber-950/90 text-amber-100' : 'border-rose-700/60 bg-rose-950/90 text-rose-100'
      }`}
    >
      <div className="flex items-center gap-2">
        {restarting ? <RefreshCw className="h-4 w-4 animate-spin text-amber-300" /> : <WifiOff className="h-4 w-4 text-rose-300" />}
        <span className="font-semibold">{restarting ? 'Máy chủ đang khởi động lại…' : 'Mất kết nối máy chủ'}</span>
        <span className="opacity-80">
          {restarting
            ? 'Luồng realtime sẽ tự kết nối lại; dữ liệu tự cập nhật khi máy chủ sẵn sàng.'
            : `Đang tự kiểm tra /api/health mỗi ${HEALTH_POLL_MS / 1000} giây; banner tự ẩn khi máy chủ hoạt động lại.`}
        </span>
      </div>
      <button
        type="button"
        disabled={checking}
        onClick={() => setCheckNonce((n) => n + 1)}
        className="rounded border border-current/40 px-2 py-0.5 font-medium hover:bg-white/5 disabled:opacity-50"
      >
        {checking ? 'Đang kiểm tra…' : 'Thử kết nối ngay'}
      </button>
    </div>
  );
}
