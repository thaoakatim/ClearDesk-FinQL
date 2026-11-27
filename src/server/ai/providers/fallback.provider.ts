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
    if (lower.includes('kyb') || lower.includes('mrc-') || lower.includes('quầy')) {
      const mrcMatch = prompt.match(/MRC-[A-Z0-9-]+/i);
      return {
        kind: 'VERIFY_MERCHANT_KYB',
        merchantId: mrcMatch?.[0]?.toUpperCase() ?? 'MRC-GHOST-401',
        crossCheck: ['OWNER_CCCD', 'TAX_REGISTRY', 'STOREFRONT_VISION', 'DEVICE_CLUSTER'],
        maxSharedDeviceAccounts: 3,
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
    if (prompt.toLowerCase().includes('kyb')) {
      return {
        businessName: 'Tạp hóa Bình Minh',
        ownerName: 'Võ Văn Tám',
        taxCode: '0399887766',
        visualAnomalyScore: 72,
        notes: 'Ảnh mặt tiền thiếu biển hiệu khớp GPKD (Fallback pre-computed OCR).',
      } as T;
    }
    const isNapasTimeout = prompt.toLowerCase().includes('napas');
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
