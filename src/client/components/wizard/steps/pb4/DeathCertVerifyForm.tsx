import { useState, type FormEvent } from 'react';
import type { VisionOcrFields, VisionResult } from '@shared/types';
import { Check, CheckCircle2, Loader2, Lock, ShieldCheck, XCircle } from 'lucide-react';
import { checkDraft, toDraft, toFields, type OcrDraft } from '@client/components/case/ocr/ocr-draft';
import { Button, Pill } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import {
  allVerified,
  buildVerificationRows,
  createInitialChecked,
  type DeathCertDraftInput,
  type EstateSubjectRef,
  type VerifyRowKey,
} from './pb4-verify';

interface DeathCertVerifyFormProps {
  result: VisionResult;
  ticketSubjectRef: string;
  estateSubject: EstateSubjectRef | null | undefined;
  lock: string | null;
  submitting: boolean;
  onConfirm: (fields: VisionOcrFields) => void;
}

const INPUT =
  'w-full rounded-lg border bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-disabled focus:outline-none focus:border-momo-pink-plus2 focus:ring-2 focus:ring-momo-pink-minus2 disabled:bg-subtle disabled:opacity-60';

/**
 * PB4 step 1 right-pane 7-field verification form: staff verify each extracted field (and compare
 * fullName & nationalId against the customer profile) before confirming.
 */
export function DeathCertVerifyForm({
  result,
  ticketSubjectRef,
  estateSubject,
  lock,
  submitting,
  onConfirm,
}: DeathCertVerifyFormProps) {
  const [draft, setDraft] = useState<OcrDraft>(() => toDraft(result.fields));
  const [checked, setChecked] = useState<Record<VerifyRowKey, boolean>>(() => createInitialChecked());

  if (draft.target !== 'PB4_DEATH_CERT') return null;

  const dcDraft: DeathCertDraftInput = draft;
  const rows = buildVerificationRows(dcDraft, estateSubject);
  const check = checkDraft(draft, ticketSubjectRef, result.fields);
  const hasDraftErrors = Object.keys(check.errors).length > 0;
  const verifiedCount = rows.filter((r) => checked[r.key]).length;
  const ready = allVerified(checked, rows) && !hasDraftErrors && check.maskedCount === 0;
  const disabled = submitting || lock !== null;

  const updateField = (key: VerifyRowKey, value: string) => {
    setDraft((prev) => (prev.target === 'PB4_DEATH_CERT' ? { ...prev, [key]: value } : prev));
    setChecked((prev) => ({ ...prev, [key]: false }));
  };

  const toggleChecked = (key: VerifyRowKey) => {
    setChecked((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || disabled) return;
    onConfirm(toFields(draft));
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-card border border-info-border bg-info-bg/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-info-text">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          Đối chiếu 7 thông tin giấy chứng tử
        </div>
        <Pill tone={verifiedCount === rows.length ? 'success' : 'warning'} className="tabular-nums">
          {verifiedCount}/{rows.length} đã kiểm tra
        </Pill>
      </div>

      {result.requiresManualEntry && (
        <div className="rounded-lg border border-warning-border bg-warning-bg px-2.5 py-1.5 text-xs text-warning-text">
          OCR không đọc tự động được — hãy nhập tay đúng theo giấy chứng tử gốc rồi đánh dấu kiểm tra từng dòng.
        </div>
      )}

      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {rows.map((row) => {
          const fieldErr = check.errors[row.key];
          const isChecked = checked[row.key];
          return (
            <div key={row.key} className="space-y-1 px-2.5 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={`dc-${row.key}`} className="text-[11px] font-semibold text-ink-secondary">
                  {row.label}
                </label>
                <div className="flex items-center gap-1.5">
                  {row.match === true && (
                    <Pill tone="success" className="text-[10px]">
                      Khớp hồ sơ khách
                    </Pill>
                  )}
                  {row.match === false && (
                    <Pill tone="danger" className="inline-flex items-center gap-1 text-[10px]">
                      <XCircle className="h-3 w-3" aria-hidden="true" />
                      Không khớp
                    </Pill>
                  )}
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={isChecked}
                    onClick={() => toggleChecked(row.key)}
                    className={cx(
                      'inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-momo disabled:opacity-50',
                      isChecked
                        ? 'border-success-border bg-success-bg text-success-text'
                        : 'border-line-strong bg-subtle text-ink-secondary hover:border-momo-pink-minus1 hover:text-momo-pink-plus2',
                    )}
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    Đã kiểm tra
                  </button>
                </div>
              </div>

              <div className="grid gap-1.5 sm:grid-cols-[1fr_auto] sm:items-center">
                <input
                  id={`dc-${row.key}`}
                  type={row.inputType}
                  value={row.value}
                  disabled={disabled}
                  onChange={(e) => updateField(row.key, e.target.value)}
                  className={cx(
                    INPUT,
                    fieldErr || row.match === false ? 'border-danger-solid' : 'border-line-strong',
                    (row.key === 'nationalId' || row.key === 'subjectRef') && 'font-mono',
                  )}
                />
                {row.subjectValue && (
                  <div className="rounded-lg border border-line bg-subtle px-2 py-1 text-[11px] text-ink-muted">
                    Hồ sơ: <span className="font-medium text-ink">{row.subjectValue}</span>
                  </div>
                )}
              </div>
              {fieldErr && <div className="text-[11px] text-danger-text">{fieldErr}</div>}
            </div>
          );
        })}
      </div>

      {check.warnings.map((w) => (
        <div key={w} className="rounded-lg border border-warning-border bg-warning-bg px-2.5 py-1.5 text-xs text-warning-text">
          {w}
        </div>
      ))}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="submit"
          variant="primary"
          disabled={disabled || !ready}
          title={lock ?? (!ready ? 'Kiểm tra đủ 7 thông tin và đảm bảo họ tên, CCCD khớp hồ sơ khách' : undefined)}
          leftIcon={
            submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : lock ? (
              <Lock className="h-4 w-4" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )
          }
        >
          {submitting ? 'Đang xác nhận…' : 'Xác nhận thông tin giấy chứng tử'}
        </Button>
        {lock && <span className="text-xs text-warning-text">🔒 {lock}</span>}
      </div>
    </form>
  );
}
