import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { HandoffCheckPhoneResponse, HandoffStatus } from '@shared/types';
import { CheckCircle2, Clock, Fingerprint, KeyRound, Loader2, ShieldAlert, ShieldX, Smartphone } from 'lucide-react';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { SkeletonCard } from '@client/components/common/Skeleton';
import { Button, Pill } from '@client/components/ui';
import { apiClient, type HandoffPublicView } from '@client/lib/api-client';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { cx } from '@client/lib/cx';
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

const INPUT_CLASS =
  'h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-muted transition-momo focus:border-momo-pink-plus2 focus:outline-none';

/** G1: the demo checks OTP 123456 + a checkbox only; no real biometric SDK is integrated. */
function DemoSimulationTag() {
  return <Pill tone="info">Face/NFC — GIẢ LẬP DEMO</Pill>;
}

type StepState = 'todo' | 'done' | 'locked';

/** Numbered step marker: pink when pending, green with a check when the step's input is ready. */
function StepBadge({ index, state }: { index: number; state: StepState }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold',
        state === 'done' && 'border-success-border bg-success-bg text-success-text',
        state === 'todo' && 'border-momo-pink-minus1 bg-momo-pink-minus2 text-momo-pink-plus2',
        state === 'locked' && 'border-line bg-canvas text-ink-disabled',
      )}
    >
      {state === 'done' ? <CheckCircle2 className="size-3.5" /> : index}
    </span>
  );
}

function StepSection({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx('space-y-2 rounded-card border border-line bg-surface p-3.5 shadow-card', className)}>{children}</section>;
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
  const phoneState: StepState = phoneValid && phoneCheck?.available ? 'done' : 'todo';
  const otpState: StepState = otpCode.trim().length >= 4 ? 'done' : 'todo';
  const biometricState: StepState = biometricMatch ? 'done' : 'todo';

  return (
    <div className="space-y-3 text-[13px] text-ink">
      <div className="space-y-1.5 rounded-card border border-line bg-subtle p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Smartphone className="size-4 text-momo-pink-plus2" />
            Ví cần gắn SĐT chính chủ
          </span>
          {handoff.status === 'PENDING' && (
            <Pill
              tone={expired ? 'danger' : 'brand'}
              size="md"
              icon={<Clock className="size-3" />}
              aria-label="Thời gian còn lại"
              className="font-mono tabular-nums"
            >
              {expired ? 'Hết hạn' : formatCountdown(handoff.expires_at, now)}
            </Pill>
          )}
        </div>
        <div className="font-mono text-[12px] text-ink-secondary">
          {handoff.target_account_id} <span className="text-ink-muted">(hợp nhất từ {handoff.source_account_id})</span>
        </div>
        <div className="font-mono text-[11px] text-ink-muted">Mã yêu cầu: {handoff.handoff_id}</div>
      </div>

      {finalState ? (
        <div
          role="status"
          className={cx(
            'space-y-1.5 rounded-card border p-4',
            finalState.tone === 'ok'
              ? 'border-success-border bg-success-bg text-success-text'
              : 'border-danger-border bg-danger-bg text-danger-text',
          )}
        >
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            {finalState.tone === 'ok' ? <CheckCircle2 className="size-4" /> : <ShieldX className="size-4" />}
            {finalState.title}
          </div>
          <p className="text-[13px] leading-relaxed">{finalState.text}</p>
        </div>
      ) : (
        <>
          <StepSection>
            <div className="flex items-center gap-2">
              <StepBadge index={1} state={phoneState} />
              <label htmlFor={`handoff-phone-${handoff.handoff_id}`} className="block text-[13px] font-semibold text-ink">
                Số điện thoại chính chủ mới
              </label>
            </div>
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
                className={cx(INPUT_CLASS, 'flex-1 font-mono tabular-nums')}
              />
              <Button
                variant="secondary-brand"
                size="lg"
                disabled={busy !== null || !phoneValid}
                loading={busy === 'check'}
                onClick={() => void handleCheckPhone()}
              >
                Kiểm tra trùng
              </Button>
            </div>
            {!phoneValid && <div className="text-[12px] text-warning-text">Số điện thoại gồm 9–15 chữ số.</div>}
            {phoneCheck && (
              <div className={cx('text-[12px] font-medium', phoneCheck.available ? 'text-success-text' : 'text-danger-text')}>
                {phoneCheck.message}
              </div>
            )}
          </StepSection>

          <StepSection>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StepBadge index={2} state={otpState} />
                <label htmlFor={`handoff-otp-${handoff.handoff_id}`} className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                  <KeyRound className="size-3.5 text-momo-pink-plus2" />
                  Mã OTP SMS (Demo: 123456)
                </label>
              </div>
              <DemoSimulationTag />
            </div>
            <input
              id={`handoff-otp-${handoff.handoff_id}`}
              value={otpCode}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              onChange={(e) => setOtpCode(e.target.value.replace(/[^\d]/g, ''))}
              className={cx(INPUT_CLASS, 'font-mono tracking-[0.3em] tabular-nums')}
            />
          </StepSection>

          <StepSection>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StepBadge index={3} state={biometricState} />
                <label className="flex cursor-pointer items-center gap-2 text-[13px] font-semibold text-ink">
                  <input
                    type="checkbox"
                    checked={biometricMatch}
                    onChange={(e) => setBiometricMatch(e.target.checked)}
                    className="size-4 accent-momo-pink-plus2"
                  />
                  <Fingerprint className="size-3.5 text-momo-pink-plus2" />
                  Khuôn mặt / NFC CCCD khớp
                </label>
              </div>
              <DemoSimulationTag />
            </div>
            <p className="text-[12px] leading-relaxed text-ink-muted">
              Bản demo chỉ kiểm tra OTP 123456 và ô đánh dấu này; không tích hợp SDK sinh trắc học thật. Bỏ đánh dấu để thử
              trường hợp sai khuôn mặt (sai 3 lần sẽ khóa liên kết).
            </p>
          </StepSection>

          {actionError && <ErrorNotice error={actionError} />}

          <div className="flex flex-col gap-2 pt-1">
            <Button
              variant="primary"
              size="lg"
              fullWidth
              disabled={busy !== null || expired || !phoneValid || otpCode.trim().length < 4}
              loading={busy === 'verify'}
              onClick={() => void handleVerify()}
              className="whitespace-normal text-center"
            >
              Xác thực kép &amp; kích hoạt ví (Resume Saga Pha 2)
            </Button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleExpireNow()}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-[10px] border border-warning-border bg-warning-bg px-3 py-2 text-[13px] font-semibold text-warning-text transition-momo hover:border-[#FEC84B] hover:bg-[#FEF0C7] hover:text-[#93370D] active:bg-[#FEDF89] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === 'expire' ? <Loader2 className="size-3.5 animate-spin" /> : <Clock className="size-3.5" />}
              Mô phỏng hết hạn TTL (Expire Now → Rollback)
            </button>
          </div>
        </>
      )}

      {handoff.failed_attempts > 0 && handoff.status === 'PENDING' && (
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-warning-text">
          <ShieldAlert className="size-3.5" />
          Đã xác thực sai {handoff.failed_attempts}/3 lần.
        </div>
      )}
    </div>
  );
}
