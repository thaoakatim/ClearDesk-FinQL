import { useState, type ReactNode } from 'react';
import type { HandoffStatus, IdentityClusterAccount, IdentityClusterResult, RunDetailResponse } from '@shared/types';
import { ArrowLeftRight, Check, HelpCircle, Smartphone, X } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { CopyButton } from '@client/components/common/CopyButton';
import { Button, Card, Pill, type PillTone } from '@client/components/ui';
import { walletStatusInfo } from '@client/lib/copy/status-labels';
import { cx } from '@client/lib/cx';
import { formatCountdown, formatDateTime, formatVnd } from '@client/lib/format';
import { isIdentityClusterPayload, latestFinqlPayload } from '@client/lib/run-rules';
import { useNow } from '@client/lib/use-now';
import { bankTokenLabel, buildMatchVerdict, describeDevice } from '@client/components/wizard/steps/pb1/pb1-summary';
import { computeMatchScore, type MatchScoreResult } from './match-score';

/** Risk Ops auto-escalates above 80. */
const RISK_ESCALATE_ABOVE = 80;

function riskTone(score: number): PillTone {
  if (score > RISK_ESCALATE_ABOVE) return 'danger';
  if (score >= 40) return 'warning';
  return 'success';
}

export function identityCluster(detail: RunDetailResponse): IdentityClusterResult | null {
  return latestFinqlPayload(detail, isIdentityClusterPayload) as unknown as IdentityClusterResult | null;
}

function WalletMetric({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cx('min-w-0', wide && 'col-span-2')}>
      <dt className="text-[11px] text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words text-[12px] font-medium leading-[1.35] text-ink">{children}</dd>
    </div>
  );
}

function WalletCard({ account, tag }: { account: IdentityClusterAccount; tag: string }) {
  const statusInfo = walletStatusInfo(account.status);
  const device = describeDevice(account.device_fingerprint);
  const tokenText =
    account.bank_tokens.length > 0
      ? account.bank_tokens.map((t) => bankTokenLabel(t)).join(', ')
      : 'Chưa liên kết ngân hàng';

  return (
    <Card as="article" padding="sm" aria-label={`${tag} ${account.account_id}`} className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-1.5">
        <div className="min-w-0">
          <div className="type-caption font-semibold text-momo-pink-plus2">{tag}</div>
          <div className="break-all font-mono text-[12px] font-semibold text-ink">{account.account_id}</div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1">
          {account.is_recycled_sim && <Pill tone="warning">SIM thu hồi</Pill>}
          <Pill tone={statusInfo.tone} title={statusInfo.explanation}>
            {statusInfo.label}
          </Pill>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-line pt-2 text-[12px]">
        <WalletMetric label="Chủ ví">
          <span className="font-semibold">{account.full_name}</span>
        </WalletMetric>
        <WalletMetric label="Số điện thoại">
          <span className="font-mono">{account.phone}</span>
        </WalletMetric>
        <WalletMetric label="CCCD / CMND">
          <span className="font-mono">{account.national_id}</span>
          {account.legacy_cmnd_9 && (
            <span className="block font-mono text-[11px] text-ink-muted">CMND cũ: {account.legacy_cmnd_9}</span>
          )}
        </WalletMetric>
        <WalletMetric label="Mã khách hàng">
          <span className="font-mono">{account.cif_id}</span>
        </WalletMetric>
        <WalletMetric label="Số dư khả dụng">
          <span className="num-tabular font-semibold text-success-text">{formatVnd(account.available_vnd)}</span>
        </WalletMetric>
        <WalletMetric label="Túi Thần Tài chờ rút">
          <span className={cx('num-tabular', account.savings_pending_withdrawal_vnd > 0 && 'font-semibold text-warning-text')}>
            {formatVnd(account.savings_pending_withdrawal_vnd)}
          </span>
        </WalletMetric>
        <WalletMetric label="Dư nợ Ví Trả Sau">
          <span className={cx('num-tabular', account.paylater_active_debt_vnd > 0 && 'font-semibold text-danger-text')}>
            {formatVnd(account.paylater_active_debt_vnd)}
          </span>
        </WalletMetric>
        <WalletMetric label="Giao dịch đang treo">
          <span className="num-tabular">{account.pending_txn_count}</span>
        </WalletMetric>
        <WalletMetric label="Thiết bị">
          <span className={cx(device.suspicious ? 'font-semibold text-danger-text' : 'text-ink')}>{device.label}</span>
        </WalletMetric>
        <WalletMetric label="Nguy cơ chiếm đoạt">
          <Pill tone={riskTone(account.ato_risk_score)} className="num-tabular mt-0.5">
            {account.ato_risk_score}/100
          </Pill>
        </WalletMetric>
        <WalletMetric label="Ngân hàng liên kết" wide>
          <span>{tokenText}</span>
        </WalletMetric>
      </dl>
    </Card>
  );
}

function MatchSummary({ match }: { match: MatchScoreResult }) {
  const [showHint, setShowHint] = useState(false);
  const verdict = buildMatchVerdict(match);

  if (!match.applicable) {
    return (
      <Card surface="subtle" padding="sm" className="type-caption text-ink-secondary">
        Cụm hiện có {match.accountCount} ví nên chưa đủ cặp ví để tính độ khớp.
      </Card>
    );
  }

  return (
    <Card padding="sm" className="space-y-2" aria-label="Độ khớp thông tin giữa các ví">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-momo-pink-plus2">
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            <span className="type-card-label">{verdict.title}</span>
          </span>
          <span className="type-h1 num-tabular text-ink-black" aria-label={`Độ khớp ${match.score} phần trăm`}>
            {match.score}%
          </span>
          <Pill tone={verdict.tone} size="md">
            {verdict.conclusion}
          </Pill>
        </div>

        <button
          type="button"
          aria-expanded={showHint}
          aria-label="Cách tính điểm độ khớp"
          title={verdict.formulaHint}
          onClick={() => setShowHint((v) => !v)}
          className="transition-momo inline-flex items-center gap-1 rounded-full border border-line bg-subtle px-2 py-1 text-[11px] font-medium text-ink-muted hover:border-momo-pink-minus1 hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
        >
          <HelpCircle aria-hidden="true" className="size-3.5" />
          Cách tính
        </button>
      </div>

      <div className="h-1.5 overflow-hidden rounded-full bg-back-btn" aria-hidden="true">
        <div
          className={cx('h-full rounded-full', match.aboveThreshold ? 'bg-success-solid' : 'bg-warning-solid')}
          style={{ width: `${match.score}%` }}
        />
      </div>

      <ul className="flex flex-wrap gap-1.5" aria-label="Các dấu hiệu đối chiếu">
        {match.signals.map((signal) => (
          <li
            key={signal.id}
            className={cx(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
              signal.matched
                ? 'border-success-border bg-success-bg text-success-text'
                : 'border-line bg-subtle text-ink-muted',
            )}
          >
            {signal.matched ? (
              <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <X className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            <span>{signal.label}</span>
          </li>
        ))}
      </ul>

      {showHint && <p className="type-caption text-ink-muted">{verdict.formulaHint}</p>}
    </Card>
  );
}

/**
 * PB1 step 1 left pane: horizontal match summary at the top and side-by-side wallet comparison cards below.
 */
export function WalletComparePanel({ detail }: { detail: RunDetailResponse }) {
  const accounts = identityCluster(detail)?.accounts ?? [];

  if (accounts.length === 0) {
    return (
      <Card padding="sm" className="type-caption text-ink-muted">
        Đang chờ kết quả tra cứu các ví cùng chủ. Thông tin ví sẽ tự hiển thị ngay khi hoàn tất.
      </Card>
    );
  }

  const match = computeMatchScore(accounts);
  const tags = accounts.map((_, i) => `Ví ${String.fromCharCode(65 + (i % 26))}`);

  return (
    <section className="space-y-3" aria-label="So sánh ví trong cùng hồ sơ">
      <MatchSummary match={match} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {accounts.map((account, i) => (
          <WalletCard key={account.account_id} account={account} tag={tags[i]} />
        ))}
      </div>
    </section>
  );
}

const HANDOFF_STATUS_META: Record<HandoffStatus, { label: string; tone: PillTone }> = {
  PENDING: { label: 'Chờ khách xác thực', tone: 'warning' },
  VERIFIED: { label: 'Khách đã xác thực', tone: 'success' },
  EXPIRED: { label: 'Đã hết hạn (đã hoàn lại)', tone: 'danger' },
  LOCKED_FRAUD: { label: 'Tạm khóa do xác thực sai', tone: 'danger' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

/**
 * PB1 step 3 right pane: Customer new-phone verification portal launcher.
 * Plain-Vietnamese copy (no TTL / Expire Now / Face/NFC / Customer Handoff Portal / Pha 2 jargon).
 */
export function HandoffLauncherPanel({ detail }: { detail: RunDetailResponse }) {
  const { setHandoffTokenOpen, handoffTokenByRun } = useWorkspace();
  const handoff = detail.customerHandoff;
  const token = handoff?.demo_handoff_token ?? handoffTokenByRun[detail.run.run_id] ?? null;
  const link = token ? `${window.location.origin}/handoff/${encodeURIComponent(token)}` : null;
  const pending = handoff?.status === 'PENDING';
  const now = useNow(pending);
  const timedOut = pending && handoff ? Date.parse(handoff.expires_at) <= now : false;

  let disabledReason: string | null = null;
  if (!handoff) {
    disabledReason = 'Chưa có liên kết xác thực. Hệ thống sẽ tạo liên kết ngay sau khi chuẩn bị xong ví đích.';
  } else if (!pending) {
    disabledReason = `Liên kết không còn chờ xác thực (${HANDOFF_STATUS_META[handoff.status].label}).`;
  } else if (timedOut) {
    disabledReason = 'Liên kết đã quá thời hạn 30 phút; hệ thống đang hoàn lại các bước trước.';
  } else if (!token) {
    disabledReason = 'Không tìm thấy mã liên kết mô phỏng cho ticket này.';
  }

  const statusMeta = handoff ? HANDOFF_STATUS_META[handoff.status] : null;

  return (
    <Card padding="sm" className="space-y-3 text-sm" aria-label="Khách xác thực số điện thoại mới">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-1.5 text-ink">
          <Smartphone className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
          Khách xác thực SĐT mới
        </div>
        {statusMeta && <Pill tone={statusMeta.tone}>{statusMeta.label}</Pill>}
      </div>

      {handoff && (
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-subtle px-3 py-2">
            <dt className="type-caption text-ink-muted">Hiệu lực còn lại</dt>
            <dd className="num-tabular font-mono text-base font-bold text-ink">
              {pending ? (timedOut ? 'Hết hạn' : formatCountdown(handoff.expires_at, now)) : '—'}
            </dd>
          </div>
          <div className="rounded-xl border border-line bg-subtle px-3 py-2">
            <dt className="type-caption text-ink-muted">Hết hạn lúc</dt>
            <dd className="text-[13px] font-medium tabular-nums text-ink">{formatDateTime(handoff.expires_at)}</dd>
          </div>
          <div className="rounded-xl border border-line bg-subtle px-3 py-2">
            <dt className="type-caption text-ink-muted">Xác thực của khách</dt>
            <dd className="flex flex-wrap gap-1 pt-0.5">
              <Pill tone={handoff.otp_verified ? 'success' : 'neutral'}>OTP {handoff.otp_verified ? 'đã khớp' : 'chưa'}</Pill>
              <Pill tone={handoff.biometric_verified ? 'success' : 'neutral'}>
                Khuôn mặt {handoff.biometric_verified ? 'đã khớp' : 'chưa'}
              </Pill>
            </dd>
          </div>
        </dl>
      )}

      <div className="space-y-1.5 rounded-xl border border-info-border bg-info-bg px-3 py-2 text-xs text-info-text">
        <div className="flex flex-wrap items-center gap-1.5">
          <Pill tone="info">Mô phỏng kiểm thử</Pill>
          <span>Màn hình khách dùng dữ liệu OTP và khuôn mặt mô phỏng để kiểm tra quy trình.</span>
        </div>
        <div>
          <span className="font-semibold">Mô phỏng hết hạn:</span> bấm nút này bên trong màn hình khách để thử trường
          hợp quá 30 phút và kiểm tra hệ thống tự hoàn lại hai ví như ban đầu.
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          variant="primary"
          size="lg"
          className="flex-1"
          disabled={disabledReason !== null}
          title={disabledReason ?? undefined}
          leftIcon={<Smartphone className="h-4 w-4" aria-hidden="true" />}
          onClick={() => token && setHandoffTokenOpen(token)}
        >
          Mở màn hình khách hàng
        </Button>
        {link && pending && !timedOut && (
          <CopyButton text={link} label="Sao chép liên kết" copiedLabel="Đã sao chép liên kết" className="py-2.5" />
        )}
      </div>

      {disabledReason && (
        <p role="status" className="type-caption text-warning-text">
          {disabledReason}
        </p>
      )}
      {link && pending && !timedOut && (
        <>
          <div className="break-all rounded-[10px] bg-subtle px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary">{link}</div>
          <p className="type-caption text-ink-muted">
            Có thể dán liên kết vào tab ẩn danh để đóng vai khách hàng xác thực từ điện thoại hoặc trình duyệt khác.
          </p>
        </>
      )}
    </Card>
  );
}

/** Legacy composition (case detail pane): cluster comparison plus the handoff launcher once a handoff exists. */
export function ConsolidationView({ detail }: { detail: RunDetailResponse }) {
  const { handoffTokenByRun } = useWorkspace();
  const hasHandoff = Boolean(detail.customerHandoff) || Boolean(handoffTokenByRun[detail.run.run_id]);

  return (
    <div className="space-y-3">
      <WalletComparePanel detail={detail} />
      {hasHandoff && <HandoffLauncherPanel detail={detail} />}
    </div>
  );
}
