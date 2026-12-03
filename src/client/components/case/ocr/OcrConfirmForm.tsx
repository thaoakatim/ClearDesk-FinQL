import { useState, type FormEvent, type ReactNode } from 'react';
import type { VisionOcrFields, VisionResult } from '@shared/types';
import { EyeOff, Loader2, Lock, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { Button } from '@client/components/ui';
import { formatVnd } from '@client/lib/format';
import { checkDraft, emptyHeir, parseVndInput, toDraft, toFields, type HeirDraft, type OcrDraft } from './ocr-draft';

interface OcrConfirmFormProps {
  result: VisionResult;
  ticketSubjectRef: string;
  /** Role lock from `can(role, 'UPLOAD_CONFIRM_OCR')`; null = allowed. */
  lock: string | null;
  submitting: boolean;
  onConfirm: (fields: VisionOcrFields) => void;
}

const INPUT =
  'w-full rounded-[10px] border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-disabled focus:outline-none focus:border-momo-pink-plus2 focus:ring-3 focus:ring-momo-pink-minus2 disabled:bg-subtle disabled:opacity-60';

function inputClass(error: string | undefined): string {
  return `${INPUT} ${error ? 'border-danger-solid' : 'border-line-strong'}`;
}

function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-ink-secondary">{label}</span>
      {children}
      {error ? <span className="block text-xs text-danger-text">{error}</span> : hint && <span className="block text-[11px] text-ink-muted">{hint}</span>}
    </label>
  );
}

/** Select-all on focus so a masked value is replaced in one keystroke. */
const selectOnFocus = (event: { currentTarget: HTMLInputElement }) => event.currentTarget.select();

/**
 * Human confirmation of OCR fields (O5/O8). A heir CCCD masked for Tier 1 may be left exactly as
 * shown: the server substitutes the id it read from the image (need-to-know). A masked value that
 * was partly edited is refused; to change a CCCD, retype all 9 / 12 digits.
 */
export function OcrConfirmForm({ result, ticketSubjectRef, lock, submitting, onConfirm }: OcrConfirmFormProps) {
  const [draft, setDraft] = useState<OcrDraft>(() => toDraft(result.fields));
  const [showErrors, setShowErrors] = useState(false);
  const check = checkDraft(draft, ticketSubjectRef, result.fields);
  const hasErrors = Object.keys(check.errors).length > 0;
  const errorFor = (key: string): string | undefined => (showErrors || check.errors[key]?.includes('bị che') ? check.errors[key] : undefined);
  const disabled = submitting || lock !== null;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setShowErrors(true);
    if (hasErrors || disabled) return;
    onConfirm(toFields(draft));
  };

  const updateHeir = (index: number, patch: Partial<HeirDraft>) => {
    setDraft((prev) =>
      prev.target === 'PB4_NOTARIZED'
        ? { ...prev, heirs: prev.heirs.map((h, i) => (i === index ? { ...h, ...patch } : h)) }
        : prev,
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-card border border-info-border bg-info-bg/40 p-3 md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-info-text">
          <ShieldCheck className="h-3.5 w-3.5" />
          Kiểm tra, sửa nếu cần &amp; xác nhận dữ liệu OCR
        </div>
        <span className="text-[11px] text-ink-muted">Dữ liệu đã xác nhận dùng cho bước đối chiếu</span>
      </div>

      {result.requiresManualEntry && (
        <div className="rounded-[10px] border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-text">
          OCR không khả dụng cho ảnh này — các trường để trống, hãy nhập tay đúng theo giấy tờ gốc.
        </div>
      )}

      {check.maskedCount > 0 && (
        <div className="flex items-start gap-1.5 rounded-[10px] border border-momo-pink-plus1 bg-momo-pink-minus2 px-3 py-2 text-xs text-momo-pink-plus2">
          <EyeOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-momo-pink-plus2" />
          <span>
            {check.maskedCount} giá trị bị che đã bị sửa dở. Giữ nguyên giá trị che (ví dụ CCCD 079******201) hoặc nhập lại số
            đầy đủ từ giấy tờ gốc.
          </span>
        </div>
      )}
      {check.maskedCount === 0 && check.keptMaskedCount > 0 && (
        <div className="flex items-start gap-1.5 rounded-[10px] border border-momo-pink-minus1 bg-momo-pink-minus2 px-3 py-2 text-xs text-momo-pink-plus2">
          <EyeOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-momo-pink-plus2" />
          <span>
            {check.keptMaskedCount} số CCCD đang được che theo phân quyền tuyến dưới. Giữ nguyên để hệ thống dùng đúng số
            đã đọc từ ảnh; nếu cần sửa, nhập lại đầy đủ 9 hoặc 12 chữ số.
          </span>
        </div>
      )}

      {draft.target === 'PB2_BILL' && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Mã giao dịch trên bill" error={errorFor('txnId')} hint="Định dạng TXN-…, dùng để đối chiếu sổ cái 3 bên">
            <input
              value={draft.txnId}
              disabled={disabled}
              onFocus={selectOnFocus}
              onChange={(e) => setDraft({ ...draft, txnId: e.target.value.toUpperCase() })}
              className={`${inputClass(errorFor('txnId'))} font-mono`}
              placeholder="TXN-…"
            />
          </Field>
          <Field
            label="Số tiền trên bill (VND)"
            error={errorFor('claimedAmount')}
            hint={(() => {
              const amount = parseVndInput(draft.claimedAmount);
              return amount !== null && !Number.isNaN(amount) ? `= ${formatVnd(amount)}` : 'Để trống nếu bill không ghi số tiền';
            })()}
          >
            <input
              value={draft.claimedAmount}
              disabled={disabled}
              inputMode="numeric"
              onChange={(e) => setDraft({ ...draft, claimedAmount: e.target.value })}
              className={inputClass(errorFor('claimedAmount'))}
              placeholder="500000"
            />
          </Field>
        </div>
      )}

      {draft.target === 'PB4_DEATH_CERT' && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Mã hồ sơ người mất" error={errorFor('subjectRef')} hint={`Phải trùng mã của ticket: ${ticketSubjectRef}`}>
            <input
              value={draft.subjectRef}
              disabled={disabled}
              onChange={(e) => setDraft({ ...draft, subjectRef: e.target.value })}
              className={`${inputClass(errorFor('subjectRef'))} font-mono`}
            />
          </Field>
          <Field label="Ngày mất (YYYY-MM-DD)" error={errorFor('deathDate')} hint="Là ngày hiệu lực để kiểm kê tài sản">
            <input
              type="date"
              value={draft.deathDate}
              disabled={disabled}
              onChange={(e) => setDraft({ ...draft, deathDate: e.target.value })}
              className={inputClass(errorFor('deathDate'))}
            />
          </Field>
          <Field label="Họ tên người mất" error={errorFor('fullName')}>
            <input
              value={draft.fullName}
              disabled={disabled}
              onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
              className={inputClass(errorFor('fullName'))}
            />
          </Field>
          <Field label="Ngày sinh (YYYY-MM-DD)" error={errorFor('dateOfBirth')}>
            <input
              type="date"
              value={draft.dateOfBirth}
              disabled={disabled}
              onChange={(e) => setDraft({ ...draft, dateOfBirth: e.target.value })}
              className={inputClass(errorFor('dateOfBirth'))}
            />
          </Field>
          <Field label="CCCD / CMND người mất" error={errorFor('nationalId')}>
            <input
              value={draft.nationalId}
              disabled={disabled}
              onFocus={selectOnFocus}
              onChange={(e) => setDraft({ ...draft, nationalId: e.target.value.replace(/\s/g, '') })}
              className={`${inputClass(errorFor('nationalId'))} font-mono`}
            />
          </Field>
          <Field label="Nơi mất" error={errorFor('placeOfDeath')}>
            <input
              value={draft.placeOfDeath}
              disabled={disabled}
              onChange={(e) => setDraft({ ...draft, placeOfDeath: e.target.value })}
              className={inputClass(errorFor('placeOfDeath'))}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Quê quán" error={errorFor('hometown')}>
              <input
                value={draft.hometown}
                disabled={disabled}
                onChange={(e) => setDraft({ ...draft, hometown: e.target.value })}
                className={inputClass(errorFor('hometown'))}
              />
            </Field>
          </div>
        </div>
      )}

      {draft.target === 'PB4_NOTARIZED' && (
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Mã hồ sơ người mất" error={errorFor('subjectRef')} hint={`Ticket: ${ticketSubjectRef}`}>
              <input
                value={draft.subjectRef}
                disabled={disabled}
                onChange={(e) => setDraft({ ...draft, subjectRef: e.target.value })}
                className={`${inputClass(errorFor('subjectRef'))} font-mono`}
              />
            </Field>
            <Field label="Ngày bắt đầu niêm yết" error={errorFor('noticeStartDate')} hint="Điều 59 Luật Công chứng 2024: ≥ 15 ngày">
              <input
                type="date"
                value={draft.noticeStartDate}
                disabled={disabled}
                onChange={(e) => setDraft({ ...draft, noticeStartDate: e.target.value })}
                className={inputClass(errorFor('noticeStartDate'))}
              />
            </Field>
            <Field label="Ngày công chứng" error={errorFor('notarizedDate')}>
              <input
                type="date"
                value={draft.notarizedDate}
                disabled={disabled}
                onChange={(e) => setDraft({ ...draft, notarizedDate: e.target.value })}
                className={inputClass(errorFor('notarizedDate'))}
              />
            </Field>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink-secondary">Người thừa kế ({draft.heirs.length})</span>
              <button
                type="button"
                disabled={disabled || draft.heirs.length >= 20}
                onClick={() => setDraft({ ...draft, heirs: [...draft.heirs, emptyHeir()] })}
                className="transition-momo inline-flex h-8 items-center gap-1 rounded-[10px] border border-momo-pink-minus1 bg-momo-pink-minus2 px-2.5 text-xs font-semibold text-momo-pink-plus2 hover:border-momo-pink-plus1 hover:bg-momo-pink-minus1/60 hover:text-momo-pink-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="h-3 w-3" />
                Thêm người thừa kế
              </button>
            </div>
            {errorFor('heirs') && <div className="text-xs text-danger-text">{errorFor('heirs')}</div>}
            {draft.heirs.map((heir, i) => (
              <div key={heir.key} className="grid grid-cols-[1fr_1fr_80px_auto] items-start gap-1.5">
                <div>
                  <input
                    aria-label={`Họ tên người thừa kế ${i + 1}`}
                    value={heir.fullName}
                    disabled={disabled}
                    placeholder="Họ tên"
                    onChange={(e) => updateHeir(i, { fullName: e.target.value })}
                    className={inputClass(errorFor(`heirs.${i}.fullName`))}
                  />
                  {errorFor(`heirs.${i}.fullName`) && (
                    <span className="block text-[11px] text-danger-text">{errorFor(`heirs.${i}.fullName`)}</span>
                  )}
                </div>
                <div>
                  <input
                    aria-label={`CCCD người thừa kế ${i + 1}`}
                    value={heir.nationalId}
                    disabled={disabled}
                    inputMode="numeric"
                    placeholder="CCCD 12 số"
                    onFocus={selectOnFocus}
                    onChange={(e) => updateHeir(i, { nationalId: e.target.value.replace(/\s/g, '') })}
                    className={`${inputClass(errorFor(`heirs.${i}.nationalId`))} font-mono`}
                  />
                  {errorFor(`heirs.${i}.nationalId`) && (
                    <span className="block text-[11px] text-danger-text">{errorFor(`heirs.${i}.nationalId`)}</span>
                  )}
                </div>
                <div>
                  <input
                    aria-label={`Tỷ lệ hưởng người thừa kế ${i + 1} (%)`}
                    value={heir.sharePercent}
                    disabled={disabled}
                    inputMode="decimal"
                    placeholder="%"
                    onChange={(e) => updateHeir(i, { sharePercent: e.target.value })}
                    className={inputClass(errorFor(`heirs.${i}.sharePercent`))}
                  />
                  {errorFor(`heirs.${i}.sharePercent`) && (
                    <span className="block text-[11px] text-danger-text">{errorFor(`heirs.${i}.sharePercent`)}</span>
                  )}
                </div>
                <button
                  type="button"
                  aria-label={`Xóa người thừa kế ${i + 1}`}
                  disabled={disabled || draft.heirs.length <= 1}
                  onClick={() => setDraft({ ...draft, heirs: draft.heirs.filter((_, j) => j !== i) })}
                  className="transition-momo rounded-[10px] border border-line-strong bg-surface p-2 text-ink-muted hover:border-danger-border hover:bg-danger-bg hover:text-danger-text disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {check.warnings.map((warning) => (
        <div key={warning} className="rounded-[10px] border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-text">
          {warning}
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          disabled={disabled || (showErrors && hasErrors) || check.maskedCount > 0}
          title={lock ?? undefined}
          leftIcon={
            submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : lock ? (
              <Lock className="h-4 w-4" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )
          }
        >
          {submitting ? 'Đang xác nhận…' : 'Xác nhận dữ liệu OCR'}
        </Button>
        {lock && <span className="text-xs text-warning-text">🔒 {lock}</span>}
        {showErrors && hasErrors && check.maskedCount === 0 && (
          <span className="text-xs text-danger-text">Sửa các trường báo đỏ trước khi xác nhận.</span>
        )}
      </div>
    </form>
  );
}
