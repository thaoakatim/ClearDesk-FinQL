import type { IAiProvider } from '../provider';

const ID = '(?:CIF|ACC|TXN)-[A-Z0-9]+(?:-[A-Z0-9]+)*';
const ALL_IDS = new RegExp(`\\b${ID}\\b`, 'gi');
// Copilot Chat appends a server-built "[Ticket context: PLAYBOOK_X SUBJECT]"; the last one wins.
const BRACKET_CONTEXT = new RegExp(`\\[Ticket context:\\s*(PLAYBOOK_\\d_[A-Z_]+)\\s+(${ID})\\]`, 'gi');
// Ticket creation and scenario inject prompts start with "PLAYBOOK_X SUBJECT ...".
const LEADING_CONTEXT = new RegExp(`^\\s*(PLAYBOOK_\\d_[A-Z_]+)\\s+(${ID})`, 'i');

interface TicketContext {
  playbook: string;
  subject: string;
}

function extractTicketContext(prompt: string): TicketContext | null {
  const bracketed = [...prompt.matchAll(BRACKET_CONTEXT)].pop();
  const m = bracketed ?? LEADING_CONTEXT.exec(prompt);
  return m ? { playbook: m[1].toUpperCase(), subject: m[2].toUpperCase() } : null;
}

/** Every CIF/ACC/TXN id in order of appearance. Typed text comes before the appended ticket context. */
function extractIds(prompt: string): string[] {
  const seen = new Set<string>();
  for (const m of prompt.matchAll(ALL_IDS)) seen.add(m[0].toUpperCase());
  return [...seen];
}

const ESTATE_INCLUDE_FIELDS = [
  'WALLET.balance',
  'SAVINGS.balance',
  'PARTNER_LOANS.debt',
  'AUTO_DEBITS.active',
  'RECURRING_BILLS.active',
  'PENDING_DISPUTES.hold',
  'POST_DATE_TXN.list',
];

const reconcileSpec = (transactionId: string) => ({
  kind: 'RECONCILE_TXN' as const,
  transactionId,
  across: ['CORE_LEDGER', 'NAPAS_SWITCH', 'MERCHANT_ACK'],
});

const traceSpec = (sourceAccountId: string) => ({
  kind: 'TRACE_MONEY_TRAIL' as const,
  sourceAccountId,
  depthHops: 3,
  withinMinutes: 15,
});

const estateSpec = (nationalIdOrCif: string) => ({
  kind: 'AUDIT_ESTATE_CLAIM' as const,
  nationalIdOrCif,
  // Death date on the synthetic certificate for CIF-ESTATE-001 (see seed-data.ts).
  effectiveDate: '2026-11-18',
  includeFields: ESTATE_INCLUDE_FIELDS,
});

const identitySpec = (cifId: string) => ({
  kind: 'IDENTITY_CLUSTER' as const,
  matchPredicates: [{ field: 'cif_id', op: '=', value: cifId }],
  combinator: 'OR',
  includeFields: ['WALLET.balance', 'PAYLATER.active_debt', 'SAVINGS.pending_withdrawal', 'ATO_RISK.score'],
  policyId: 'SAFE_CONSOLIDATION_V1',
});

/** Query for a target id, chosen by its prefix. A PB4 CIF is an estate audit. */
function specForId(id: string, playbook: string | undefined): object {
  if (id.startsWith('TXN-')) return reconcileSpec(id);
  if (id.startsWith('ACC-')) return traceSpec(id);
  return playbook === 'PLAYBOOK_4_ESTATE' || id.startsWith('CIF-ESTATE-') ? estateSpec(id) : identitySpec(id);
}

export class FallbackAiProvider implements IAiProvider {
  readonly providerName = 'fallback' as const;

  /**
   * Deterministic prompt → FinQL spec. The target is always an id from the prompt: one the user typed,
   * else the ticket subject. The demo defaults (TXN-FAKE-999999, ACC-VICTIM-301, CIF-ESTATE-001,
   * CIF-1001) apply only when the prompt names no id at all, so Copilot Chat on a ticket never queries
   * an unrelated customer (which the NĐ 13/2023 scope guard would flag as a SOC alert).
   */
  async generateStructuredSpec<T>(prompt: string, _schema: object): Promise<T> {
    void _schema;
    const lower = prompt.toLowerCase();
    const context = extractTicketContext(prompt);
    const ids = extractIds(prompt);
    const firstOf = (prefix: string) => ids.find((id) => id.startsWith(prefix));
    const noIdsAtAll = ids.length === 0;

    if (lower.includes('txn-') || lower.includes('bill') || lower.includes('napas')) {
      const txnId = firstOf('TXN-') ?? (noIdsAtAll ? 'TXN-FAKE-999999' : undefined);
      if (txnId) return reconcileSpec(txnId) as T;
    }
    if (lower.includes('trace') || lower.includes('lừa') || lower.includes('hop') || lower.includes('acc-victim')) {
      const accountId = firstOf('ACC-') ?? (noIdsAtAll ? 'ACC-VICTIM-301' : undefined);
      if (accountId) return traceSpec(accountId) as T;
    }
    // PB4 estate branch stays after the PB2/PB3 branches so it never captures their prompts.
    if (
      lower.includes('estate') ||
      lower.includes('thừa kế') ||
      lower.includes('chứng tử') ||
      lower.includes('cif-estate-')
    ) {
      const estateCif =
        firstOf('CIF-ESTATE-') ??
        (context?.playbook === 'PLAYBOOK_4_ESTATE' ? firstOf('CIF-') : undefined) ??
        (noIdsAtAll ? 'CIF-ESTATE-001' : undefined);
      if (estateCif) return estateSpec(estateCif) as T;
    }

    const target = ids[0];
    return (target ? specForId(target, context?.playbook) : identitySpec('CIF-1001')) as T;
  }

  async analyzeImage<T>(
    _imageBuffer: Buffer,
    _mimeType: string,
    prompt: string,
    _schema: object,
  ): Promise<T> {
    void _schema;
    const lowerPrompt = prompt.toLowerCase();
    // The notarized agreement is checked first: its hint also mentions "estate".
    if (
      lowerPrompt.includes('notarized_heir_agreement') ||
      lowerPrompt.includes('notarized') ||
      lowerPrompt.includes('công chứng')
    ) {
      // Synthetic OCR of public/samples/notarized-estate-sample.png. The sample image must show these
      // exact values. 18 days of public notice satisfies Điều 59 (>= 15); shares total 100%.
      return {
        documentType: 'NOTARIZED_HEIR_AGREEMENT',
        subjectRef: 'CIF-ESTATE-001',
        deathDate: '2026-11-18',
        noticeStartDate: '2026-11-19',
        notarizedDate: '2026-12-07',
        heirs: [
          { fullName: 'Võ Thị Lan', nationalId: '079165001201', sharePercent: 60 },
          { fullName: 'Võ Minh Khôi', nationalId: '079192001202', sharePercent: 40 },
        ],
        visualAnomalyScore: 6,
        notes: 'Văn bản thỏa thuận phân chia di sản đã công chứng, đọc đủ ngày niêm yết, ngày công chứng và tỷ lệ hưởng (đọc ở chế độ dự phòng).',
      } as T;
    }
    if (
      lowerPrompt.includes('estate') ||
      lowerPrompt.includes('chứng tử') ||
      lowerPrompt.includes('thừa kế') ||
      lowerPrompt.includes('death certificate')
    ) {
      // Synthetic estate-document OCR result: no real PII, sandbox reference only.
      return {
        documentType: 'DEATH_CERTIFICATE',
        subjectRef: 'CIF-ESTATE-001',
        deathDate: '2026-11-18',
        fullName: 'Võ Văn Thịnh',
        dateOfBirth: '1960-05-14',
        nationalId: '079160009001',
        hometown: 'Phường Bến Thành, Quận 1, Thành phố Hồ Chí Minh',
        placeOfDeath: 'Thành phố Hồ Chí Minh',
        visualAnomalyScore: 8,
        notes: 'Giấy chứng tử mẫu đọc được đầy đủ trường bắt buộc (đọc ở chế độ dự phòng).',
      } as T;
    }
    const isNapasTimeout = lowerPrompt.includes('napas');
    return {
      extractedTxnId: isNapasTimeout ? 'TXN-NAPAS-TIMEOUT-881' : 'TXN-FAKE-999999',
      claimedAmountVnd: isNapasTimeout ? 320000 : 500000,
      visualAnomalyScore: isNapasTimeout ? 12 : 84,
      notes: isNapasTimeout
        ? 'Biên lai hợp lệ cần đối chiếu cổng NAPAS (đọc ở chế độ dự phòng).'
        : 'Nghi vấn chỉnh sửa phông chữ ở số tiền & mã giao dịch (đọc ở chế độ dự phòng) — tiếp tục đối chiếu sổ cái.',
    } as T;
  }

  /**
   * Neutral sentence that never repeats any part of the prompt. Callers that need content (Decision
   * Brief, Copilot answer, family draft) build their own deterministic Vietnamese text when aiMode is
   * "fallback", so this string is only a last-resort placeholder.
   */
  async synthesizeText(_prompt: string): Promise<string> {
    void _prompt;
    return 'Chế độ dự phòng: chưa có mô hình AI khả dụng, nội dung được tổng hợp theo quy tắc xác định từ kết quả FinQL đã che PII. Vui lòng xem Policy Card và Task Trace để biết chi tiết.';
  }
}
