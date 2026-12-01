import { useCallback, useEffect, useState } from 'react';
import type { HandoffCheckPhoneResponse, HandoffStatus } from '@shared/types';
import { CheckCircle2, Clock, Fingerprint, KeyRound, Loader2, ShieldAlert, ShieldX, Smartphone } from 'lucide-react';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { SkeletonCard } from '@client/components/common/Skeleton';
import { apiClient, type HandoffPublicView } from '@client/lib/api-client';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { formatCountdown } from '@client/lib/format';

interface HandoffVerificationPanelProps {
  token: string;
  /** Called after a successful verification (the Ops view refreshes its run). */
  onVerified?: (runId: string) => void;
  /** Called after the demo "Expire Now" (the Ops view refreshes its run). */
  onExpired?: (runId: string) => void;
}

const PHONE_PATTERN = /^\d{9,15}$/;

const FINAL_STATES: Record<Exclude<HandoffStatus, 'PENDING'>, { title: string; text: string; tone: 'ok' | 'bad' }> = {
  VERIFIED: {
    title: 'Đã xác thực thành công',
    text: 'Ví đã được kích hoạt với số điện thoại chính chủ mới. Bạn có thể đóng trang này.',
    tone: 'ok',
  },
  EXPIRED: {
    title: 'Liên kết đã hết hạn',
    text: 'Quá thời hạn 30 phút nên giao dịch hợp nhất ví đã được hoàn nguyên an toàn. Vui lòng liên hệ MoMo để tạo yêu cầu mới.',
    tone: 'bad',
  },
  LOCKED_FRAUD: {
    title: 'Liên kết đã bị khóa',
    text: 'Xác thực sai 3 lần nên liên kết bị khóa để bảo vệ tài khoản. Vui lòng liên hệ tổng đài MoMo.',
    tone: 'bad',
  },
  CANCELLED: { title: 'Liên kết đã bị hủy', text: 'Yêu cầu này không còn hiệu lực.', tone: 'bad' },
};

/** G1: the demo checks OTP 123456 + a checkbox only; no real biometric SDK is integrated. */
function DemoSimulationTag() {
  return (
    <span className="inline-flex items-center rounded border border-amber-500/70 bg-amber-950/60 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
      Face/NFC — GIẢ LẬP DEMO
    </span>
  );
}

/**
 * Customer Handoff verification (F8), shared by the in-app modal and the public /handoff/:token
 * page. Every call is resolved by the token only: no X-Demo-Session, no staff persona.
 */
export function HandoffVerificationPanel({ token, onVerified, onExpired }: HandoffVerificationPanelProps) {
  const [handoff, setHandoff] = useState<HandoffPublicView | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [phone, setPhone] = useState('0977888999');
  const [otpCode, setOtpCode] = useState('123456');
  const [biometricMatch, setBiometricMatch] = useState(true);
  const [phoneCheck, setPhoneCheck] = useState<HandoffCheckPhoneResponse | null>(null);
  const [busy, setBusy] = useState<'check' | 'verify' | 'expire' | null>(null);
  const [actionError, setActionError] = useState<ApiError | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const loadHandoff = useCallback(async () => {
    try {
      const { handoff: view } = await apiClient.getHandoff(token);
      setHandoff(view);
      setLoadError(null);
    } catch (err) {
      setLoadError(toApiError(err));
    }
  }, [token]);

  useEffect(() => {
    void loadHandoff();
  }, [loadHandoff]);

  const pending = handoff?.status === 'PENDING';
  useEffect(() => {
    if (!pending) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [pending]);

  const expired = handoff ? Date.parse(handoff.expires_at) <= now : false;
  // The 5s TTL reaper flips the row to EXPIRED shortly after the deadline: re-read once then.
  useEffect(() => {
    if (!pending || !expired) return undefined;
    const timer = window.setTimeout(() => void loadHandoff(), 6000);
    return () => window.clearTimeout(timer);
  }, [pending, expired, loadHandoff]);

  const run = async <T,>(kind: 'check' | 'verify' | 'expire', action: () => Promise<T>): Promise<T | null> => {
    if (busy) return null;
    setBusy(kind);
    setActionError(null);
    try {
      return await action();
    } catch (err) {
      const apiErr = toApiError(err);
      setActionError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const phoneValid = PHONE_PATTERN.test(phone.trim());

  const handleCheckPhone = async () => {
    const result = await run('check', () => apiClient.checkHandoffPhone(token, phone.trim()));
    if (result) setPhoneCheck(result);
  };

  const handleVerify = async () => {
    const result = await run('verify', () =>
      apiClient.verifyHandoff(token, { phone: phone.trim(), otpCode: otpCode.trim(), biometricMatch }),
    );
    await loadHandoff();
    if (result) onVerified?.(result.runId);
  };

  const handleExpireNow = async () => {
    const result = await run('expire', () => apiClient.expireHandoffNow(token));
    await loadHandoff();
    if (result) onExpired?.(result.runId);
  };

  if (!handoff) {
    return loadError ? <ErrorNotice error={loadError} onRetry={() => void loadHandoff()} /> : <SkeletonCard lines={4} />;
  }

  const finalState = handoff.status === 'PENDING' ? null : FINAL_STATES[handoff.status];

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-3 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-semibold text-slate-100">
            <Smartphone className="h-4 w-4 text-pink-300" />
            Ví cần gắn SĐT chính chủ
          </span>
          {handoff.status === 'PENDING' && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono tabular-nums ${
                expired ? 'bg-rose-950 text-rose-300' : 'bg-pink-950/60 text-pink-200'
              }`}
            >
              <Clock className="h-3 w-3" />
              {expired ? 'Hết hạn' : formatCountdown(handoff.expires_at, now)}
            </span>
          )}
        </div>
        <div className="font-mono text-[11px] text-slate-300">
          {handoff.target_account_id} <span className="text-slate-500">(hợp nhất từ {handoff.source_account_id})</span>
        </div>
        <div className="text-[10px] text-slate-500">Mã yêu cầu: {handoff.handoff_id}</div>
      </div>

      {finalState ? (
        <div
          role="status"
          className={`rounded-xl border p-4 space-y-1.5 ${
            finalState.tone === 'ok' ? 'border-emerald-700/60 bg-emerald-950/30 text-emerald-100' : 'border-rose-700/60 bg-rose-950/30 text-rose-100'
          }`}
        >
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            {finalState.tone === 'ok' ? <CheckCircle2 className="h-4 w-4" /> : <ShieldX className="h-4 w-4" />}
            {finalState.title}
          </div>
          <p>{finalState.text}</p>
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            <label htmlFor={`handoff-phone-${handoff.handoff_id}`} className="block font-medium text-slate-300">
              Số điện thoại chính chủ mới
            </label>
            <div className="flex gap-2">
              <input
                id={`handoff-phone-${handoff.handoff_id}`}
                value={phone}
                inputMode="tel"
                autoComplete="tel"
                onChange={(e) => {
                  setPhone(e.target.value.replace(/[^\d]/g, ''));
                  setPhoneCheck(null);
                }}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white focus:outline-none focus:border-pink-500"
              />
              <button
                type="button"
                disabled={busy !== null || !phoneValid}
                onClick={() => void handleCheckPhone()}
                className="rounded-lg border border-slate-600 px-2.5 py-2 text-slate-200 hover:bg-slate-800 disabled:opacity-50"
              >
                {busy === 'check' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Kiểm tra trùng'}
              </button>
            </div>
            {!phoneValid && <div className="text-[11px] text-amber-300">Số điện thoại gồm 9–15 chữ số.</div>}
            {phoneCheck && (
              <div className={phoneCheck.available ? 'text-emerald-300' : 'text-rose-300'}>{phoneCheck.message}</div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`handoff-otp-${handoff.handoff_id}`} className="flex items-center gap-1.5 font-medium text-slate-300">
                <KeyRound className="h-3.5 w-3.5 text-pink-300" />
                Mã OTP SMS (Demo: 123456)
              </label>
              <DemoSimulationTag />
            </div>
            <input
              id={`handoff-otp-${handoff.handoff_id}`}
              value={otpCode}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              onChange={(e) => setOtpCode(e.target.value.replace(/[^\d]/g, ''))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono tracking-[0.3em] text-white focus:outline-none focus:border-pink-500"
            />
          </div>

          <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-200">
                <input type="checkbox" checked={biometricMatch} onChange={(e) => setBiometricMatch(e.target.checked)} />
                <Fingerprint className="h-3.5 w-3.5 text-pink-300" />
                Khuôn mặt / NFC CCCD khớp
              </label>
              <DemoSimulationTag />
            </div>
            <p className="text-[11px] text-slate-400">
              Bản demo chỉ kiểm tra OTP 123456 và ô đánh dấu này; không tích hợp SDK sinh trắc học thật. Bỏ đánh dấu để thử
              trường hợp sai khuôn mặt (sai 3 lần sẽ khóa liên kết).
            </p>
          </div>

          {actionError && <ErrorNotice error={actionError} />}

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={busy !== null || expired || !phoneValid || otpCode.trim().length < 4}
              onClick={() => void handleVerify()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
            >
              {busy === 'verify' && <Loader2 className="h-4 w-4 animate-spin" />}
              Xác thực kép &amp; kích hoạt ví (Resume Saga Pha 2)
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleExpireNow()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-600/60 bg-amber-950/30 py-2 text-amber-200 hover:bg-amber-900/40 disabled:opacity-50"
            >
              {busy === 'expire' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Clock className="h-3.5 w-3.5" />}
              Mô phỏng hết hạn TTL (Expire Now → Rollback)
            </button>
          </div>
        </>
      )}

      {handoff.failed_attempts > 0 && handoff.status === 'PENDING' && (
        <div className="flex items-center gap-1.5 text-[11px] text-amber-300">
          <ShieldAlert className="h-3.5 w-3.5" />
          Đã xác thực sai {handoff.failed_attempts}/3 lần.
        </div>
      )}
    </div>
  );
}
