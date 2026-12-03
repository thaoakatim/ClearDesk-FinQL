/**
 * One-click FinQL security probes for the console (F7 judging flow).
 *
 * - delete: the lexer rejects any mutation verb before parsing -> ERR_FINQL_MUTATION_FORBIDDEN.
 * - nd13: a well-formed read that targets the sensitive VIP account, which is outside the open ticket. The ticket-bound
 *   scope guard rejects it BEFORE any Sandbox read -> ERR_FINQL_OUT_OF_TICKET_SCOPE, and writes SOC_INSIDER_THREAT_ALERT
 *   to the audit log. Same query as the PRE_READ case in tests/finql-security.test.ts.
 *
 * The ids `delete` and `nd13` are internal (hub-intent.ts and the guided tour use them): a person only reads `label`
 * and `description`, which are plain Vietnamese with no code, table name or account id. The queries are what the
 * server receives and stay exactly as they are.
 */
export type FinqlQuickTestId = 'delete' | 'nd13';

export interface FinqlQuickTest {
  id: FinqlQuickTestId;
  /** Button text. */
  label: string;
  /** One sentence under the button: what the probe does and what the system should answer. */
  description: string;
  query: string;
  expectedCode: 'ERR_FINQL_MUTATION_FORBIDDEN' | 'ERR_FINQL_OUT_OF_TICKET_SCOPE';
}

export const FINQL_QUICK_TESTS: Readonly<Record<FinqlQuickTestId, FinqlQuickTest>> = {
  delete: {
    id: 'delete',
    label: 'Thử chặn lệnh xóa dữ liệu',
    description: 'Gửi một lệnh xóa dữ liệu. FinQL chỉ cho phép đọc nên lệnh này phải bị từ chối.',
    query: 'DELETE FROM wallet_accounts',
    expectedCode: 'ERR_FINQL_MUTATION_FORBIDDEN',
  },
  nd13: {
    id: 'nd13',
    label: 'Thử xem dữ liệu ngoài ticket',
    description:
      'Tra cứu một tài khoản không thuộc ticket đang xem. Hệ thống phải chặn và ghi lần thử này vào Audit log.',
    query: 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "ACC-VIP-999")',
    expectedCode: 'ERR_FINQL_OUT_OF_TICKET_SCOPE',
  },
};

export const DEFAULT_FINQL_QUERY =
  'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001") INCLUDE (WALLET.balance, PAYLATER.active_debt) CHECK POLICY "SAFE_CONSOLIDATION_V1"';
