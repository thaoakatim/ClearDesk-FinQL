import { useEffect, useState, type ReactNode } from 'react';
import type { HandoffStatus, IdentityClusterAccount, IdentityClusterResult, RunDetailResponse } from '@shared/types';
import { ArrowLeftRight, Check, Smartphone, X } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';
import { CopyButton } from '@client/components/common/CopyButton';
import { Button, Card, Pill, type PillTone } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { formatCountdown, formatDateTime, formatVnd } from '@client/lib/format';
import { isIdentityClusterPayload, latestFinqlPayload } from '@client/lib/run-rules';
import { computeMatchScore, MATCH_SCORE_THRESHOLD, type MatchScoreResult } from './match-score';

const ACCOUNT_STATUS_TONES: Record<IdentityClusterAccount['status'], PillTone> = {
  ACTIVE: 'success',
  LOCKED_FOR_MIGRATION: 'warning',
  PENDING_PHONE_BINDING: 'warning',
  CLOSED_CONSOLIDATED: 'neutral',
  FROZEN_OUTBOUND: 'danger',
  FROZEN_ESTATE_HOLD: 'danger',
  CLOSED_ESTATE_SETTLED: 'neutral',
};

/** Policy engine auto-escalates to PB3 when the ATO score is above 80. */
const ATO_ESCALATE_ABOVE = 80;

function atoTone(score: number): PillTone {
  if (score > ATO_ESCALATE_ABOVE) return 'danger';
  if (score >= 40) return 'warning';
  return 'success';
}

function identityCluster(detail: RunDetailResponse): IdentityClusterResult | null {
  return latestFinqlPayload(detail, isIdentityClusterPayload) as unknown as IdentityClusterResult | null;
}

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="type-caption shrink-0 text-ink-muted">{label}</dt>
      <dd className="min-w-0 text-right text-[13px] font-medium text-ink">{children}</dd>
    </div>
  );
}

function WalletCard({ account, tag }: { account: IdentityClusterAccount; tag: string }) {
  const activeTokens = account.bank_tokens.filter((t) => t.status === 'ACTIVE').length;
  return (
    <Card as="article" aria-label={`${tag} ${account.account_id}`} className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="type-caption font-semibold uppercase tracking-wide text-momo-pink-plus2">{tag}</div>
          <div className="break-all font-mono text-sm font-semibold text-ink">{account.account_id}</div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1">
          {account.is_recycled_sim && <Pill tone="warning">SIM thu hồi</Pill>}
          <Pill tone={ACCOUNT_STATUS_TONES[account.status]} className="font-mono">
            {account.status}
          </Pill>
        </div>
      </div>

      <div className="type-caption text-ink-secondary">
        Chủ ví: <span className="font-semibold text-ink">{account.full_name}</span>
      </div>

      <dl className="divide-y divide-line border-t border-line">
        <Metric label="SĐT">
          <span className="font-mono">{account.phone}</span>
        </Metric>
        <Metric label="CCCD / CMND">
          <span className="font-mono">{account.national_id}</span>
        </Metric>
        <Metric label="Số dư khả dụng">
          <span className="font-semibold tabular-nums text-success-text">{formatVnd(account.available_vnd)}</span>
        </Metric>
        <Metric label="Ví Trả Sau (dư nợ)">
          <span className={cx('tabular-nums', account.paylater_active_debt_vnd > 0 && 'text-warning-text')}>
            {formatVnd(account.paylater_active_debt_vnd)}
          </span>
        </Metric>
        <Metric label="Giao dịch đang treo">
          <span className="tabular-nums">{account.pending_txn_count}</span>
        </Metric>
        <Metric label="Token ngân hàng">
          <span className="tabular-nums">
            {activeTokens}/{account.bank_tokens.length} đang hoạt động
          </span>
        </Metric>
        <Metric label="Điểm rủi ro ATO">
          <Pill tone={atoTone(account.ato_risk_score)} className="tabular-nums">
            {account.ato_risk_score}/100
          </Pill>
        </Metric>
      </dl>
    </Card>
  );
}

function MatchSummary({ match }: { match: MatchScoreResult }) {
  if (!match.applicable) {
    return (
      <Card surface="subtle" className="type-caption flex h-full items-center text-ink-secondary">
        Cụm danh tính chỉ có {match.accountCount} ví nên chưa có cặp ví để tính Độ khớp.
      </Card>
    );
  }
  return (
    <Card className="flex h-full flex-col gap-3 md:min-w-[200px]" aria-label="Tóm tắt Độ khớp">
      <div className="flex items-center justify-center gap-1.5 text-momo-pink-plus2">
        <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
        <span className="type-caption font-semibold uppercase tracking-wide">Độ khớp</span>
      </div>
      <div className="text-center">
        <div className="type-kpi tabular-nums text-ink-black" aria-label={`Độ khớp ${match.score} phần trăm`}>
          {match.score}%
        </div>
        <Pill tone={match.aboveThreshold ? 'success' : 'warning'} size="md" className="mt-1">
          {match.aboveThreshold ? `Độ khớp > ${MATCH_SCORE_THRESHOLD}%` : `Độ khớp ≤ ${MATCH_SCORE_THRESHOLD}%`}
        </Pill>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-back-btn" aria-hidden="true">
        <div
          className={cx('h-full rounded-full', match.aboveThreshold ? 'bg-success-solid' : 'bg-warning-solid')}
          style={{ width: `${match.score}%` }}
        />
      </div>
      <ul className="space-y-1">
        {match.signals.map((signal) => (
          <li key={signal.id} className="flex items-center gap-1.5 text-xs">
            {signal.matched ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-success-text" aria-label="Khớp" />
            ) : (
              <X className="h-3.5 w-3.5 shrink-0 text-ink-disabled" aria-label="Không khớp" />
            )}
            <span className={signal.matched ? 'text-ink' : 'text-ink-muted'}>{signal.label}</span>
            <span className="ml-auto tabular-nums text-ink-muted">+{signal.weight}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * PB1 step 1: the wallets of the identity cluster side by side with the "Độ khớp" summary.
 * Two wallets show as Ví A ↔ Ví B; one wallet or more than two fall back to a card grid.
 */
export function WalletComparePanel({ detail }: { detail: RunDetailResponse }) {
  const accounts = identityCluster(detail)?.accounts ?? [];

  if (accounts.length === 0) {
    return (
      <Card className="type-caption text-ink-muted">
        Chưa có kết quả FIND IDENTITY_CLUSTER. Ví sẽ hiển thị ở đây khi Worker truy vấn xong cụm danh tính.
      </Card>
    );
  }

  const match = computeMatchScore(accounts);
  const tags = accounts.map((_, i) => `Ví ${String.fromCharCode(65 + (i % 26))}`);

  return (
    <section className="space-y-3" aria-label="So sánh ví trong cụm danh tính">
      {accounts.length === 2 ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-stretch">
          <WalletCard account={accounts[0]} tag={tags[0]} />
          <MatchSummary match={match} />
          <WalletCard account={accounts[1]} tag={tags[1]} />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {accounts.map((account, i) => (
              <WalletCard key={account.account_id} account={account} tag={tags[i]} />
            ))}
          </div>
          <MatchSummary match={match} />
        </>
      )}
      <p className="type-caption text-ink-muted">
        Độ khớp (0–100) cộng điểm các tín hiệu trùng giữa hai ví: Master CIF 40, CCCD/CMND 25, họ tên 15, thiết bị 10,
        SĐT 10. Độ khớp &gt; {MATCH_SCORE_THRESHOLD}% được coi là cùng một chủ ví. Cụm có hơn 2 ví lấy trung bình mọi
        cặp. Đây chỉ là gợi ý hiển thị; kế hoạch hợp nhất do Policy Engine quyết định.
      </p>
    </section>
  );
}

const HANDOFF_STATUS_META: Record<HandoffStatus, { label: string; tone: PillTone }> = {
  PENDING: { label: 'Chờ khách hàng xác thực', tone: 'warning' },
  VERIFIED: { label: 'Khách hàng đã xác thực', tone: 'success' },
  EXPIRED: { label: 'Đã hết hạn (Saga hoàn nguyên)', tone: 'danger' },
  LOCKED_FRAUD: { label: 'Bị khóa nghi gian lận', tone: 'danger' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

/** Current time, refreshed every second while `active`. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

/**
 * PB1 step 3: opens the Customer Handoff modal (phase 2, customer verifies the new phone).
 * Disabled with a visible reason while there is no pending handoff.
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
  if (!handoff) disabledReason = 'Chưa có phiên bàn giao. Cổng khách hàng chỉ được tạo sau khi ký duyệt Pha 1 và Saga chạy tới bước Bàn giao.';
  else if (!pending) disabledReason = `Phiên bàn giao không còn chờ xử lý (${HANDOFF_STATUS_META[handoff.status].label}).`;
  else if (timedOut) disabledReason = 'Phiên bàn giao đã quá hạn TTL; hệ thống đang hoàn nguyên Saga.';
  else if (!token) disabledReason = 'Không có token demo cho phiên này (chỉ có trong môi trường Sandbox).';

  const statusMeta = handoff ? HANDOFF_STATUS_META[handoff.status] : null;

  return (
    <Card className="space-y-3 text-sm" aria-label="Cổng bàn giao khách hàng">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="type-card-label flex items-center gap-1.5 text-ink">
          <Smartphone className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
          Pha 2 · Khách hàng tự xác thực SĐT chính chủ
        </div>
        {statusMeta && <Pill tone={statusMeta.tone}>{statusMeta.label}</Pill>}
      </div>

      {handoff && (
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-subtle px-3 py-2">
            <dt className="type-caption text-ink-muted">TTL còn lại</dt>
            <dd className="num-tabular font-mono text-base font-bold text-ink">
              {pending ? (timedOut ? 'Hết hạn' : formatCountdown(handoff.expires_at, now)) : '—'}
            </dd>
          </div>
          <div className="rounded-xl border border-line bg-subtle px-3 py-2">
            <dt className="type-caption text-ink-muted">Hết hạn lúc (expires_at)</dt>
            <dd className="text-[13px] font-medium tabular-nums text-ink">{formatDateTime(handoff.expires_at)}</dd>
          </div>
          <div className="rounded-xl border border-line bg-subtle px-3 py-2">
            <dt className="type-caption text-ink-muted">Xác thực</dt>
            <dd className="flex flex-wrap gap-1 pt-0.5">
              <Pill tone={handoff.otp_verified ? 'success' : 'neutral'}>OTP {handoff.otp_verified ? 'đã khớp' : 'chưa'}</Pill>
              <Pill tone={handoff.biometric_verified ? 'success' : 'neutral'}>
                Sinh trắc {handoff.biometric_verified ? 'đã khớp' : 'chưa'}
              </Pill>
            </dd>
          </div>
        </dl>
      )}

      <div className="space-y-1.5 rounded-xl border border-info-border bg-info-bg px-3 py-2 text-xs text-info-text">
        <div className="flex flex-wrap items-center gap-1.5">
          <Pill tone="info">Face/NFC — GIẢ LẬP DEMO</Pill>
          <span>Bước sinh trắc học trong cổng khách hàng chỉ là mô phỏng, không gọi dịch vụ eKYC thật.</span>
        </div>
        <div>
          <span className="font-semibold">Expire Now:</span> nút màu hổ phách trong cổng khách hàng mô phỏng hết hạn TTL
          30 phút ngay lập tức. Bộ dọn TTL chuyển phiên sang EXPIRED và Saga hoàn nguyên theo thứ tự ngược để chứng minh
          rollback an toàn.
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
          Mở màn hình Khách hàng (Customer Handoff Portal)
        </Button>
        {link && pending && !timedOut && (
          <CopyButton text={link} label="Sao chép link" copiedLabel="Đã sao chép link" className="py-2.5" />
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
            Dán link vào một tab ẩn danh khác để đóng vai khách hàng. Trang khách không cần X-Demo-Session.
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
