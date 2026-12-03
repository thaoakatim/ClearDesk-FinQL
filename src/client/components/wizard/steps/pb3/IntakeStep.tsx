import { useEffect, useState } from 'react';
import type { RunDetailResponse, WalletDirectoryItem } from '@shared/types';
import { AlertTriangle, CheckCircle2, FilePlus2, PhoneCall, ShieldAlert } from 'lucide-react';
import { ErrorNotice } from '@client/components/common/ErrorNotice';
import { StepGrid, StepPane } from '@client/components/layout/StepLayout';
import { Button, Card, Pill } from '@client/components/ui';
import { useWizardAction } from '@client/components/wizard/wizard-controls';
import { useWorkspace } from '@client/context/workspace-context';
import { isTransportError, notifyApiError, toApiError, type ApiError } from '@client/lib/api-error';
import { formatDateTime } from '@client/lib/format';
import { useNavigation } from '@client/navigation/navigation-context';
import {
  composeScamIntake,
  createDefaultIntakeDraft,
  hasLongDigits,
  INTAKE_CHANNEL_LABELS,
  SCAM_TYPE_OPTIONS,
  validateIntakeDraft,
  type IntakeChannel,
  type IntakeDraft,
} from './pb3-intake';

const INPUT_CLASS =
  'w-full rounded-[10px] border border-line-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-disabled focus:border-momo-pink-plus2 focus:outline-none focus:ring-3 focus:ring-momo-pink-minus2 disabled:bg-subtle disabled:opacity-60';

function UrgentBar() {
  return (
    <div
      role="status"
      className="type-caption flex items-center gap-2 rounded-xl border border-danger-border bg-danger-bg px-3 py-2 font-medium text-danger-text"
    >
      <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>Khẩn cấp: truy vết dòng tiền và chặn ví nhận tiền lừa đảo</span>
    </div>
  );
}

/**
 * PB3 step 1 ("Tiếp nhận báo lừa đảo"):
 * - When `detail === null`: HTKH intake form (6:4 split) that creates a PB3 ticket & starts tracing.
 * - When `detail !== null`: locked intake summary + "Tiếp nhận ticket mới" shortcut.
 */
export function IntakeStep({ detail }: { detail: RunDetailResponse | null }) {
  const { createCase, listWallets } = useWorkspace();
  const { goNext, startNewCase } = useNavigation();

  const [draft, setDraft] = useState<IntakeDraft>(() => createDefaultIntakeDraft());
  const [wallets, setWallets] = useState<WalletDirectoryItem[]>([]);
  const [loadingWallets, setLoadingWallets] = useState(detail === null);
  const [showErrors, setShowErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    if (detail !== null) return;
    let active = true;
    setLoadingWallets(true);
    listWallets()
      .then((rows) => {
        if (!active) return;
        setWallets(rows);
        if (rows.length > 0) {
          setDraft((prev) => (prev.accountId ? prev : { ...prev, accountId: rows[0].account_id }));
        }
      })
      .catch((err) => {
        if (!active) return;
        const apiErr = toApiError(err);
        setError(apiErr);
      })
      .finally(() => {
        if (active) setLoadingWallets(false);
      });
    return () => {
      active = false;
    };
  }, [detail, listWallets]);

  const errors = validateIntakeDraft(draft);
  const hasErrors = Object.keys(errors).length > 0;

  const submitIntake = async () => {
    setShowErrors(true);
    if (hasErrors || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const { title, description } = composeScamIntake(draft);
      await createCase({
        playbook_type: 'PLAYBOOK_3_SCAM_FREEZE',
        channel: draft.channel,
        severity: 'P0_SCAM_FREEZE',
        subject_ref_id: draft.accountId,
        title,
        description,
      });
      // NavigationProvider follows the newly created run and opens step 1/2 automatically;
      // advance to step 2 if still on step 1.
      goNext();
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
      if (isTransportError(apiErr)) notifyApiError(apiErr, 'Không tạo được hồ sơ tiếp nhận');
    } finally {
      setSubmitting(false);
    }
  };

  useWizardAction(
    detail === null
      ? {
          label: submitting ? 'Đang tạo hồ sơ & truy vết…' : 'Tiếp nhận & bắt đầu truy vết',
          onClick: () => void submitIntake(),
          loading: submitting,
          disabled: submitting,
        }
      : {
          label: 'Tiếp tục',
          onClick: goNext,
        },
  );

  if (detail !== null) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-3">
        <UrgentBar />
        <StepGrid cols="6:4" className="flex-1">
          <StepPane>
            <Card className="space-y-3 text-sm" aria-label="Thông tin tiếp nhận đã khóa">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="type-card-label flex items-center gap-1.5 text-ink">
                  <CheckCircle2 className="h-4 w-4 text-success-solid" aria-hidden="true" />
                  Đã tiếp nhận lúc {formatDateTime(detail.ticket.created_at)}
                </div>
                <Pill tone="success">Đã ghi nhận</Pill>
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
                <dt className="text-ink-muted">Kênh tiếp nhận</dt>
                <dd className="font-medium text-ink">
                  {INTAKE_CHANNEL_LABELS[detail.ticket.channel as IntakeChannel] ?? detail.ticket.channel}
                </dd>
                <dt className="text-ink-muted">Ví nạn nhân</dt>
                <dd className="font-mono font-semibold text-ink">{detail.ticket.subject_ref_id}</dd>
                <dt className="text-ink-muted">Tiêu đề hồ sơ</dt>
                <dd className="font-semibold text-ink">{detail.ticket.title}</dd>
              </dl>
              <div className="space-y-1 rounded-xl border border-line bg-subtle p-3">
                <div className="type-caption font-semibold text-ink-secondary">Mô tả sự việc khách cung cấp</div>
                <p className="type-caption whitespace-pre-wrap text-ink">{detail.ticket.description}</p>
              </div>
            </Card>
          </StepPane>

          <StepPane className="pb-12">
            <Card className="space-y-3 text-sm">
              <div className="type-card-label flex items-center gap-1.5 text-ink">
                <PhoneCall className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
                Trạng thái tiếp nhận
              </div>
              <p className="type-caption text-ink-secondary">
                Hồ sơ đã được khóa để giữ nguyên nội dung tiếp nhận ban đầu. Bấm &quot;Tiếp tục&quot; để xác nhận ví
                nạn nhân và xem sơ đồ dòng tiền.
              </p>
              <Button
                variant="outline"
                onClick={() => startNewCase('PLAYBOOK_3_SCAM_FREEZE')}
                leftIcon={<FilePlus2 className="h-4 w-4 text-momo-pink-plus2" />}
              >
                Tiếp nhận ticket mới
              </Button>
            </Card>
          </StepPane>
        </StepGrid>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <UrgentBar />
      <StepGrid cols="6:4" className="flex-1">
        <StepPane>
          <Card className="space-y-3 text-sm" aria-label="Biểu mẫu tiếp nhận báo lừa đảo">
            <div className="type-card-label text-ink">Ghi nhận thông tin từ khách hàng</div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-ink-secondary">Kênh tiếp nhận</span>
                <select
                  value={draft.channel}
                  disabled={submitting}
                  onChange={(e) => setDraft({ ...draft, channel: e.target.value as IntakeChannel })}
                  className={INPUT_CLASS}
                >
                  {Object.entries(INTAKE_CHANNEL_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-ink-secondary">Ví nạn nhân</span>
                <select
                  value={draft.accountId}
                  disabled={submitting || loadingWallets}
                  onChange={(e) => setDraft({ ...draft, accountId: e.target.value })}
                  className={INPUT_CLASS}
                >
                  {loadingWallets ? (
                    <option value="">Đang tải danh sách ví…</option>
                  ) : wallets.length === 0 ? (
                    <option value="">Không có ví khả dụng</option>
                  ) : (
                    wallets.map((w) => (
                      <option key={w.account_id} value={w.account_id}>
                        {w.holder_name} ({w.phone.slice(-3)}) · {w.account_id}
                        {w.has_recent_outbound ? ' — Có chuyển đi gần đây' : ''}
                      </option>
                    ))
                  )}
                </select>
                {showErrors && errors.accountId && <span className="block text-xs text-danger-text">{errors.accountId}</span>}
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-ink-secondary">Số tiền báo mất (VND)</span>
                <input
                  value={draft.amountVndText}
                  disabled={submitting}
                  inputMode="numeric"
                  placeholder="15000000"
                  onChange={(e) => setDraft({ ...draft, amountVndText: e.target.value })}
                  className={INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-ink-secondary">Thời điểm phát sinh</span>
                <input
                  value={draft.occurredAt}
                  disabled={submitting}
                  placeholder="Ví dụ: 14:20 hôm nay"
                  onChange={(e) => setDraft({ ...draft, occurredAt: e.target.value })}
                  className={INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-ink-secondary">Hình thức bị lừa</span>
                <select
                  value={draft.scamType}
                  disabled={submitting}
                  onChange={(e) => setDraft({ ...draft, scamType: e.target.value })}
                  className={INPUT_CLASS}
                >
                  {SCAM_TYPE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-ink-secondary">Mô tả chi tiết sự việc</span>
              <textarea
                rows={4}
                value={draft.description}
                disabled={submitting}
                placeholder="Ghi lại nội dung khách trình bày (tình huống, các bước đã làm, ví hoặc đường link liên quan)…"
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                className={INPUT_CLASS}
              />
              {showErrors && errors.description && <span className="block text-xs text-danger-text">{errors.description}</span>}
            </label>

            {hasLongDigits(draft.description) && (
              <div
                role="status"
                className="type-caption flex items-start gap-2 rounded-xl border border-warning-border bg-warning-bg px-3 py-2 text-warning-text"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Mô tả có chứa dãy số dài (có thể là SĐT hoặc CCCD). Hệ thống sẽ tự động che dãy số này trước khi gửi
                  trợ lý phân tích.
                </span>
              </div>
            )}

            {error && <ErrorNotice error={error} />}
          </Card>
        </StepPane>

        <StepPane className="pb-12">
          <Card className="space-y-2.5 text-sm">
            <div className="type-card-label flex items-center gap-1.5 text-ink">
              <PhoneCall className="h-4 w-4 text-momo-pink-plus2" aria-hidden="true" />
              Lưu ý khi tiếp nhận báo lừa đảo
            </div>
            <ul className="type-caption list-disc space-y-1.5 pl-4 text-ink-secondary">
              <li>Hỏi nhanh khách hàng số tiền vừa chuyển, thời gian phát sinh và hình thức bị lừa.</li>
              <li>Chọn đúng ví nạn nhân (ưu tiên ví có chuyển tiền đi gần đây ở đầu danh sách).</li>
              <li>Không nhập mật khẩu hay mã OTP của khách vào ô mô tả.</li>
            </ul>
          </Card>
        </StepPane>
      </StepGrid>
    </div>
  );
}
