import type { IAiProvider } from '../provider';

export class FallbackAiProvider implements IAiProvider {
  readonly providerName = 'fallback' as const;

  async generateStructuredSpec<T>(prompt: string, _schema: object): Promise<T> {
    void _schema;
    const lower = prompt.toLowerCase();
    if (lower.includes('txn-') || lower.includes('bill') || lower.includes('napas')) {
      const txnMatch = prompt.match(/TXN-[A-Z0-9-]+/i);
      return {
        kind: 'RECONCILE_TXN',
        transactionId: txnMatch?.[0]?.toUpperCase() ?? 'TXN-FAKE-999999',
        across: ['CORE_LEDGER', 'NAPAS_SWITCH', 'MERCHANT_ACK'],
      } as T;
    }
    if (lower.includes('trace') || lower.includes('lừa') || lower.includes('hop') || lower.includes('acc-victim')) {
      const accMatch = prompt.match(/ACC-[A-Z0-9-]+/i);
      return {
        kind: 'TRACE_MONEY_TRAIL',
        sourceAccountId: accMatch?.[0]?.toUpperCase() ?? 'ACC-VICTIM-301',
        depthHops: 3,
        withinMinutes: 15,
      } as T;
    }
    // PB4 estate branch stays after the PB2/PB3 branches so it never captures their prompts.
    if (
      lower.includes('estate') ||
      lower.includes('thừa kế') ||
      lower.includes('chứng tử') ||
      lower.includes('cif-estate-')
    ) {
      const cifMatch = prompt.match(/CIF-ESTATE-[A-Z0-9-]+/i);
      return {
        kind: 'AUDIT_ESTATE_CLAIM',
        nationalIdOrCif: cifMatch?.[0]?.toUpperCase() ?? 'CIF-ESTATE-001',
        // Death date on the synthetic certificate for CIF-ESTATE-001 (see seed-data.ts).
        effectiveDate: '2026-11-18',
        includeFields: [
          'WALLET.balance',
          'SAVINGS.balance',
          'PARTNER_LOANS.debt',
          'AUTO_DEBITS.active',
          'RECURRING_BILLS.active',
          'PENDING_DISPUTES.hold',
          'POST_DATE_TXN.list',
        ],
      } as T;
    }

    const cifMatch = prompt.match(/CIF-\d+/i);
    return {
      kind: 'IDENTITY_CLUSTER',
      matchPredicates: [{ field: 'cif_id', op: '=', value: cifMatch?.[0]?.toUpperCase() ?? 'CIF-1001' }],
      combinator: 'OR',
      includeFields: ['WALLET.balance', 'PAYLATER.active_debt', 'SAVINGS.pending_withdrawal', 'ATO_RISK.score'],
      policyId: 'SAFE_CONSOLIDATION_V1',
    } as T;
  }

  async analyzeImage<T>(
    _imageBuffer: Buffer,
    _mimeType: string,
    prompt: string,
    _schema: object,
  ): Promise<T> {
    void _schema;
    const lowerPrompt = prompt.toLowerCase();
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
        visualAnomalyScore: 8,
        notes: 'Giấy chứng tử mẫu đọc được đầy đủ trường bắt buộc (Fallback pre-computed OCR).',
      } as T;
    }
    const isNapasTimeout = lowerPrompt.includes('napas');
    return {
      extractedTxnId: isNapasTimeout ? 'TXN-NAPAS-TIMEOUT-881' : 'TXN-FAKE-999999',
      claimedAmountVnd: isNapasTimeout ? 320000 : 500000,
      visualAnomalyScore: isNapasTimeout ? 12 : 84,
      notes: isNapasTimeout
        ? 'Biên lai hợp lệ cần đối chiếu cổng NAPAS (Fallback OCR).'
        : 'Nghi vấn chỉnh sửa font số tiền & mã giao dịch (Fallback OCR) — tiếp tục kiểm chứng Sổ cái FinQL.',
    } as T;
  }

  async synthesizeText(prompt: string): Promise<string> {
    return `[Fallback Grounded Summary] Đã phân tích dữ liệu từ ngữ cảnh FinQL đã che PII (${prompt.slice(0, 80)}...). Vui lòng xem chi tiết bảng Policy và Task Trace bên dưới.`;
  }
}
