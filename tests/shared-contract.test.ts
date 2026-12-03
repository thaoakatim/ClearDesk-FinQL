import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { ZodError } from 'zod';
import { compileSpecToFinQL, FinQLCompileError } from '@shared/finql/compiler';
import {
  EstateIncludeFieldSchema,
  FinQLQuerySpecSchema,
  IdentityIncludeFieldSchema,
  type FinQLQuerySpec,
} from '@shared/finql/spec';
import { parseFinQL } from '@server/finql/parser';
import { validateFinQLAst } from '@server/finql/validator';
import {
  MOCK_HTKH_ESTATE_ADVISORY,
  MOCK_RUN_DETAILS,
  MOCK_TICKETS,
} from '@shared/mocks/ui-fixtures';
import { RBAC_PII_POLICY, ROLE_LABELS } from '@shared/types/rbac';
import type {
  BriefPart,
  DecisionBrief,
  EstateObligation,
  EstateObligationCategory,
  EstateObligationStatus,
  HtkhEstateAdvisory,
  RunDetailResponse,
  Ticket,
  TicketListItem,
  VisionResult,
} from '@shared/types';

// ---------------------------------------------------------------------------
// Closed runtime lists for the estate obligation domains.
// `satisfies` rejects any out-of-domain literal; the `Exact` checks below make
// a missing or extra union member a compile error, so the lists stay in sync
// with the shared types.
// ---------------------------------------------------------------------------
export const ESTATE_OBLIGATION_CATEGORIES = [
  'PARTNER_LOAN',
  'AUTO_DEBIT_BANK',
  'RECURRING_SUBSCRIPTION',
  'PENDING_DISPUTE_FEE',
] as const satisfies readonly EstateObligationCategory[];

export const ESTATE_OBLIGATION_STATUSES = [
  'ACTIVE',
  'SUSPENDED_ESTATE',
  'HELD_FOR_DISPUTE',
  'DEDUCTED',
  'CANCELLED',
] as const satisfies readonly EstateObligationStatus[];

type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const categoryListIsExhaustive: Exact<
  (typeof ESTATE_OBLIGATION_CATEGORIES)[number],
  EstateObligationCategory
> = true;
const statusListIsExhaustive: Exact<
  (typeof ESTATE_OBLIGATION_STATUSES)[number],
  EstateObligationStatus
> = true;

// Type-level assertions: out-of-domain literals must not compile.
// @ts-expect-error 'LOTTERY_WINNINGS' is not an EstateObligationCategory
const badCategory: EstateObligationCategory = 'LOTTERY_WINNINGS';
// @ts-expect-error 'PAID' is not an EstateObligationStatus
const badStatus: EstateObligationStatus = 'PAID';

const estateObligationArb: fc.Arbitrary<EstateObligation> = fc.record({
  session_id: fc.uuid(),
  obligation_id: fc.string({ minLength: 1, maxLength: 20 }),
  account_id: fc.string({ minLength: 1, maxLength: 20 }),
  category: fc.constantFrom(...ESTATE_OBLIGATION_CATEGORIES),
  provider_name: fc.string({ maxLength: 40 }),
  amount_vnd: fc.integer({ min: 0, max: 10_000_000_000 }),
  has_debit_authorization: fc.boolean(),
  status: fc.constantFrom(...ESTATE_OBLIGATION_STATUSES),
  note: fc.option(fc.string({ maxLength: 60 }), { nil: null }),
});

describe('Estate obligation domains', () => {
  it('runtime lists match the closed type domains', () => {
    expect(categoryListIsExhaustive && statusListIsExhaustive).toBe(true);
    expect(badCategory).toBe('LOTTERY_WINNINGS');
    expect(badStatus).toBe('PAID');
    expect(new Set(ESTATE_OBLIGATION_CATEGORIES).size).toBe(4);
    expect(new Set(ESTATE_OBLIGATION_STATUSES).size).toBe(5);
  });

  // Feature: b1-shared-contract-sqlite, Property 5: Estate obligation category and status domains are closed
  // **Validates: Requirements 1.2, 5.1**
  it('Property 5: generated EstateObligation values stay in the closed domains', () => {
    fc.assert(
      fc.property(estateObligationArb, (obligation) => {
        expect(ESTATE_OBLIGATION_CATEGORIES).toContain(obligation.category);
        expect(ESTATE_OBLIGATION_STATUSES).toContain(obligation.status);
      }),
      { numRuns: 200 },
    );
  });
});

// Requirements 1.5, 1.15, 6.2, 6.3, 6.4
describe('FinQLQuerySpec schema and compileSpecToFinQL', () => {
  it('compiles IDENTITY_CLUSTER to the exact FinQL string', () => {
    const spec: FinQLQuerySpec = {
      kind: 'IDENTITY_CLUSTER',
      matchPredicates: [
        { field: 'national_id', op: '=', value: '079090001234' },
        { field: 'full_name', op: '=', value: 'Nguyen Van A' },
      ],
      combinator: 'OR',
      includeFields: ['WALLET.balance', 'PAYLATER.active_debt'],
      policyId: 'SAFE_CONSOLIDATION_V1',
    };
    expect(compileSpecToFinQL(spec)).toBe(
      'FIND IDENTITY_CLUSTER MATCHING (national_id = "079090001234" OR full_name FUZZY "Nguyen Van A") INCLUDE (WALLET.balance, PAYLATER.active_debt) CHECK POLICY "SAFE_CONSOLIDATION_V1"',
    );
  });

  it('compiles RECONCILE_TXN to the exact FinQL string', () => {
    const spec: FinQLQuerySpec = {
      kind: 'RECONCILE_TXN',
      transactionId: 'TXN-NAPAS-001',
      across: ['CORE_LEDGER', 'NAPAS_SWITCH', 'MERCHANT_ACK'],
      onlyMismatch: true,
    };
    expect(compileSpecToFinQL(spec)).toBe(
      'RECONCILE TXN "TXN-NAPAS-001" ACROSS (CORE_LEDGER, NAPAS_SWITCH, MERCHANT_ACK) WHERE only_mismatch = true',
    );
  });

  it('compiles TRACE_MONEY_TRAIL to the exact FinQL string', () => {
    const spec: FinQLQuerySpec = {
      kind: 'TRACE_MONEY_TRAIL',
      sourceAccountId: 'ACC-VICTIM-01',
      depthHops: 3,
      withinMinutes: 60,
      minAmountVnd: 1000000,
      minTargetRiskScore: 70,
    };
    expect(compileSpecToFinQL(spec)).toBe(
      'TRACE MONEY_TRAIL FROM ACCOUNT "ACC-VICTIM-01" DEPTH 3 HOPS WITHIN LAST 60 MINUTES WHERE amount_vnd >= 1000000 AND target_risk_score >= 70',
    );
  });

  it('compiles AUDIT_ESTATE_CLAIM with includeFields, preserving input order', () => {
    const spec: FinQLQuerySpec = {
      kind: 'AUDIT_ESTATE_CLAIM',
      nationalIdOrCif: 'CIF-ESTATE-001',
      effectiveDate: '2026-01-15',
      includeFields: ['POST_DATE_TXN.list', 'WALLET.balance', 'PARTNER_LOANS.debt'],
    };
    expect(compileSpecToFinQL(spec)).toBe(
      'AUDIT ESTATE_CLAIM FOR "CIF-ESTATE-001" EFFECTIVE_DATE "2026-01-15" INCLUDE (POST_DATE_TXN.list, WALLET.balance, PARTNER_LOANS.debt)',
    );
  });

  it('compiles AUDIT_ESTATE_CLAIM without INCLUDE when includeFields is empty or omitted', () => {
    const expected = 'AUDIT ESTATE_CLAIM FOR "CIF-ESTATE-001" EFFECTIVE_DATE "2026-01-15"';
    expect(
      compileSpecToFinQL({
        kind: 'AUDIT_ESTATE_CLAIM',
        nationalIdOrCif: 'CIF-ESTATE-001',
        effectiveDate: '2026-01-15',
        includeFields: [],
      }),
    ).toBe(expected);

    // includeFields omitted: the schema default ([]) applies inside the compiler.
    const omitted = {
      kind: 'AUDIT_ESTATE_CLAIM',
      nationalIdOrCif: 'CIF-ESTATE-001',
      effectiveDate: '2026-01-15',
    } as unknown as FinQLQuerySpec;
    expect(compileSpecToFinQL(omitted)).toBe(expected);
  });

  it('rejects an AUDIT_ESTATE_CLAIM spec with a non YYYY-MM-DD effectiveDate', () => {
    const bad = {
      kind: 'AUDIT_ESTATE_CLAIM',
      nationalIdOrCif: 'CIF-ESTATE-001',
      effectiveDate: '15/01/2026',
      includeFields: [],
    };
    expect(() => FinQLQuerySpecSchema.parse(bad)).toThrow(ZodError);
    expect(() => compileSpecToFinQL(bad as unknown as FinQLQuerySpec)).toThrow(ZodError);
  });

  it('throws ZodError for an unknown kind and emits no FinQL string', () => {
    const unknownKind = {
      kind: 'VERIFY_MERCHANT_KYB',
      merchantId: 'MRC-GHOST-401',
    } as unknown as FinQLQuerySpec;
    let output: string | undefined;
    expect(() => {
      output = compileSpecToFinQL(unknownKind);
    }).toThrow(ZodError);
    expect(output).toBeUndefined();
  });

  it('strips ", \\r, \\n and ; from nationalIdOrCif in the emitted string literal', () => {
    const out = compileSpecToFinQL({
      kind: 'AUDIT_ESTATE_CLAIM',
      nationalIdOrCif: 'CIF"-EST;ATE\r\n-001',
      effectiveDate: '2026-01-15',
      includeFields: [],
    });
    const literal = out.slice(out.indexOf('FOR "') + 5, out.indexOf('" EFFECTIVE_DATE'));
    expect(literal).not.toMatch(/["\r\n;]/);
    expect(out).not.toMatch(/[\r\n;]/);
    expect(out).toBe('AUDIT ESTATE_CLAIM FOR "CIF -EST ATE  -001" EFFECTIVE_DATE "2026-01-15"');
  });

  it.each(['";\r\n', '   ', ' ; " '])(
    'throws ERR_FINQL_EMPTY_IDENTIFIER when an ID is empty after sanitization (%j)',
    (rawId) => {
      const spec: FinQLQuerySpec = {
        kind: 'AUDIT_ESTATE_CLAIM',
        nationalIdOrCif: rawId,
        effectiveDate: '2026-11-18',
        includeFields: [],
      };
      let output: string | undefined;
      let caught: unknown;
      try {
        output = compileSpecToFinQL(spec);
      } catch (err) {
        caught = err;
      }
      expect(output).toBeUndefined();
      expect(caught).toBeInstanceOf(FinQLCompileError);
      expect((caught as FinQLCompileError).code).toBe('ERR_FINQL_EMPTY_IDENTIFIER');
      expect((caught as Error).message).toMatch(/^ERR_FINQL_EMPTY_IDENTIFIER/);
    },
  );

  it('throws ERR_FINQL_EMPTY_IDENTIFIER for every kind that carries a string ID', () => {
    const emptyId = '";\r\n';
    const specs: FinQLQuerySpec[] = [
      {
        kind: 'IDENTITY_CLUSTER',
        matchPredicates: [{ field: 'cif_id', op: '=', value: emptyId }],
        combinator: 'OR',
        includeFields: [],
        policyId: 'SAFE_CONSOLIDATION_V1',
      },
      { kind: 'RECONCILE_TXN', transactionId: emptyId, across: ['CORE_LEDGER'], onlyMismatch: false },
      { kind: 'TRACE_MONEY_TRAIL', sourceAccountId: emptyId, depthHops: 1, withinMinutes: 15 },
    ];
    for (const spec of specs) {
      expect(() => compileSpecToFinQL(spec)).toThrow(/ERR_FINQL_EMPTY_IDENTIFIER/);
    }
  });
});

// ---------------------------------------------------------------------------
// UI fixtures (Property 6)
// `satisfies` makes any fixture that drifts from its shared type a compile error.
// ---------------------------------------------------------------------------
const KYB_REMNANT = /KYB|COUNTER_KYB|MERCHANT_KYB|VERIFY_MERCHANT_KYB|Soundbox|merchants_kyb|kyb-ghost/i;

const typedTickets = MOCK_TICKETS satisfies Ticket[];
const typedRunDetails = MOCK_RUN_DETAILS satisfies Record<string, RunDetailResponse>;
const typedAdvisory = MOCK_HTKH_ESTATE_ADVISORY satisfies HtkhEstateAdvisory;

describe('UI fixtures', () => {
  // Feature: b1-shared-contract-sqlite, Property 6: UI fixtures satisfy the contract
  // **Validates: Requirements 1.3, 1.7**
  it('Property 6: no randomly picked mock ticket contains a KYB remnant', () => {
    expect(typedTickets.length).toBeGreaterThan(0);
    fc.assert(
      fc.property(fc.constantFrom(...typedTickets), (ticket) => {
        expect(JSON.stringify(ticket)).not.toMatch(KYB_REMNANT);
      }),
      { numRuns: 100 },
    );
  });

  it('run details and the HTKH advisory fixture contain no KYB remnant', () => {
    expect(JSON.stringify(typedRunDetails)).not.toMatch(KYB_REMNANT);
    expect(JSON.stringify(typedAdvisory)).not.toMatch(KYB_REMNANT);
  });

  it('PB4 ticket uses the v1.3 estate literals', () => {
    const pb4 = typedTickets.find((t) => t.ticket_id === 'TKT-PB4-004');
    expect(pb4).toBeDefined();
    expect(pb4).toMatchObject({
      channel: 'COUNTER_ESTATE',
      severity: 'P2_ESTATE_SETTLEMENT',
      playbook_type: 'PLAYBOOK_4_ESTATE',
      status: 'WAITING_HUMAN',
      subject_ref_id: 'CIF-ESTATE-001',
    });
  });

  it('obligationGroups categories form exactly the EstateObligationCategory set', () => {
    const categories = typedAdvisory.assetAndObligationTable.obligationGroups.map((g) => g.category);
    expect(categories).toHaveLength(ESTATE_OBLIGATION_CATEGORIES.length);
    expect(new Set(categories)).toEqual(new Set(ESTATE_OBLIGATION_CATEGORIES));
  });

  // H11: additive contract fields, mirrored in the fixtures the UI develops against.
  it('every mock ticket carries latest_run_id, pointing at its run detail when there is one', () => {
    const items = MOCK_TICKETS satisfies TicketListItem[];
    for (const ticket of items) {
      expect(ticket).toHaveProperty('latest_run_id');
      const detail = typedRunDetails[ticket.ticket_id];
      if (detail) expect(ticket.latest_run_id).toBe(detail.run.run_id);
    }
  });

  // Plan 05, task 6: the Decision Brief gains two optional parts, each written on its own request and each with its own AI mode.
  it('the PB3 mock brief carries an explanation and a reassurance; the explanation is PB3 only, the customer message PB1 and PB3', () => {
    const briefOf = (ticketId: string) => typedTickets.find((t) => t.ticket_id === ticketId)?.decision_brief_json;
    const pb3 = briefOf('TKT-PB3-002');
    for (const part of [pb3?.explanation, pb3?.reassurance]) {
      expect(part?.text.trim().length ?? 0).toBeGreaterThan(40);
      expect(['bedrock', 'gemini', 'fallback']).toContain(part?.aiMode);
    }
    expect(pb3?.reassurance?.text).toContain('OTP');
    expect(briefOf('TKT-PB1-001')?.explanation).toBeUndefined();
    expect(briefOf('TKT-PB1-001')?.reassurance).toBeDefined();
    expect(briefOf('TKT-PB2-003')?.explanation).toBeUndefined();
    expect(briefOf('TKT-PB2-003')?.reassurance).toBeUndefined();
  });

  it('BriefPart takes only a known AI mode, and both parts are optional on DecisionBrief', () => {
    const part: BriefPart = { text: 'Lời giải thích.', aiMode: 'gemini' };
    // @ts-expect-error 'chatgpt' is not an AiMode
    const bad: BriefPart = { text: 'x', aiMode: 'chatgpt' };
    const minimal: DecisionBrief = { summary: 's', keyFindings: [], recommendedAction: 'r', citedTaskIds: [], aiMode: 'fallback' };
    const full: DecisionBrief = { ...minimal, explanation: part, reassurance: { ...part, aiMode: 'bedrock' } };
    expect(bad.aiMode).toBe('chatgpt');
    expect(minimal.explanation).toBeUndefined();
    expect(minimal.reassurance).toBeUndefined();
    expect(full.explanation?.aiMode).toBe('gemini');
    expect(full.reassurance?.aiMode).toBe('bedrock');
  });

  it('the PB4 run detail fixture has estateAdvisory, visionResults, outbox and childRuns', () => {
    const pb4 = typedRunDetails['TKT-PB4-004'];
    expect(pb4.run.playbook_type).toBe('PLAYBOOK_4_ESTATE');
    expect(pb4.estateAdvisory).toEqual(typedAdvisory);
    expect(pb4.childRuns?.map((c) => c.playbook_type)).toEqual(['PLAYBOOK_3_SCAM_FREEZE']);
    expect(pb4.outbox?.every((o) => o.status === 'PENDING' && o.released_at === null)).toBe(true);

    const vision = pb4.visionResults satisfies VisionResult[] | undefined;
    expect(vision?.map((v) => v.target)).toEqual(['PB4_DEATH_CERT', 'PB4_NOTARIZED']);
    for (const v of vision ?? []) {
      expect(v.fields.target).toBe(v.target);
      expect(v.requiresManualEntry).toBe(v.ocrMode === 'MANUAL_ENTRY');
      expect(v.status === 'CONFIRMED').toBe(v.confirmedFields !== null);
    }
    // Fixtures are what CSKH_TIER1 sees: heir CCCD is masked (Mask-on-Read).
    expect(JSON.stringify(vision)).not.toMatch(/\b\d{12}\b/);
    // The fixture's policy agrees with the advisory numbers.
    expect(pb4.policyEvaluation?.estateSettlement?.netPayoutVnd).toBe(
      typedAdvisory.assetAndObligationTable.projectedNetEstateVnd,
    );
  });
});

// ---------------------------------------------------------------------------
// Compiler parseability and determinism (Property 1)
// IDs deliberately mix in the characters quoteStringLiteral must strip. IDs that
// sanitize to empty/whitespace-only are rejected with ERR_FINQL_EMPTY_IDENTIFIER
// (covered by the unit tests above), so this generator keeps at least one
// surviving character.
// ---------------------------------------------------------------------------
const hostileIdArb = (maxLength: number): fc.Arbitrary<string> =>
  fc
    .string({
      minLength: 1,
      maxLength,
      unit: fc.oneof(
        { weight: 4, arbitrary: fc.constantFrom(...'ABCXYZ019-_ .ăếđ'.split('')) },
        { weight: 1, arbitrary: fc.constantFrom('"', ';', '\r', '\n', "'", '(', ')', ',') },
      ),
    })
    .filter((s) => s.replace(/["\r\n;]/g, ' ').trim().length > 0);

const isoDateArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.integer({ min: 1900, max: 2100 }),
    fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: 1, max: 28 }),
  )
  .map(
    ([y, m, d]) => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
  );

const identitySpecArb: fc.Arbitrary<FinQLQuerySpec> = fc.record({
  kind: fc.constant('IDENTITY_CLUSTER' as const),
  matchPredicates: fc.array(
    fc.record({
      field: fc.constantFrom('national_id', 'phone', 'full_name', 'cif_id') as fc.Arbitrary<
        'national_id' | 'phone' | 'full_name' | 'cif_id'
      >,
      op: fc.constantFrom('FUZZY', '=') as fc.Arbitrary<'FUZZY' | '='>,
      value: hostileIdArb(120),
    }),
    { minLength: 1, maxLength: 6 },
  ),
  combinator: fc.constantFrom('OR', 'AND') as fc.Arbitrary<'OR' | 'AND'>,
  includeFields: fc.shuffledSubarray([...IdentityIncludeFieldSchema.options]),
  policyId: fc.constant('SAFE_CONSOLIDATION_V1' as const),
});

const reconcileSpecArb: fc.Arbitrary<FinQLQuerySpec> = fc.record(
  {
    kind: fc.constant('RECONCILE_TXN' as const),
    transactionId: hostileIdArb(80),
    across: fc.shuffledSubarray(['CORE_LEDGER', 'NAPAS_SWITCH', 'MERCHANT_ACK'] as const, {
      minLength: 1,
    }),
    onlyMismatch: fc.boolean(),
  },
  { requiredKeys: ['kind', 'transactionId', 'across'] },
);

const traceSpecArb: fc.Arbitrary<FinQLQuerySpec> = fc.record(
  {
    kind: fc.constant('TRACE_MONEY_TRAIL' as const),
    sourceAccountId: hostileIdArb(80),
    depthHops: fc.constantFrom(1, 2, 3, 4) as fc.Arbitrary<1 | 2 | 3 | 4>,
    withinMinutes: fc.integer({ min: 1, max: 1440 }),
    minAmountVnd: fc.integer({ min: 0, max: 10_000_000_000 }),
    minTargetRiskScore: fc.integer({ min: 0, max: 100 }),
  },
  { requiredKeys: ['kind', 'sourceAccountId', 'depthHops', 'withinMinutes'] },
);

const auditEstateSpecArb: fc.Arbitrary<FinQLQuerySpec> = fc.record({
  kind: fc.constant('AUDIT_ESTATE_CLAIM' as const),
  nationalIdOrCif: hostileIdArb(80),
  effectiveDate: isoDateArb,
  includeFields: fc.shuffledSubarray([...EstateIncludeFieldSchema.options]),
});

const finqlSpecArb: fc.Arbitrary<FinQLQuerySpec> = fc.oneof(
  identitySpecArb,
  reconcileSpecArb,
  traceSpecArb,
  auditEstateSpecArb,
);

describe('compileSpecToFinQL parseability and determinism', () => {
  // Feature: b1-shared-contract-sqlite, Property 1: Compiler output is parseable under the EBNF and deterministic
  // **Validates: Requirements 1.4, 1.5, 6.1**
  it('Property 1: compiled output is deterministic and passes parser + validator for all 4 kinds', () => {
    fc.assert(
      fc.property(finqlSpecArb, (spec) => {
        // Generators must stay inside each schema's constraints.
        expect(() => FinQLQuerySpecSchema.parse(spec)).not.toThrow();

        const first = compileSpecToFinQL(spec);
        const second = compileSpecToFinQL(spec);
        expect(second).toBe(first);

        const ast = parseFinQL(first);
        expect(() => validateFinQLAst(ast)).not.toThrow();
        expect(ast.kind).toBe(spec.kind);
      }),
      { numRuns: 300 },
    );
  });
});

// ---------------------------------------------------------------------------
// KYB removal from the shared contract (Property 4)
// Source scan covers every .ts file under src/shared plus schema.sql; the
// runtime sample covers the exported values that carry enum literals.
// ---------------------------------------------------------------------------
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

function listTsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return listTsFiles(full);
    return name.endsWith('.ts') || name.endsWith('.tsx') ? [full] : [];
  });
}

const sharedSourceFiles = listTsFiles(join(REPO_ROOT, 'src/shared'));
const scannedFiles = [...sharedSourceFiles, join(REPO_ROOT, 'src/server/db/schema.sql')];

const exportedRuntimeValues: string[] = [
  ...Object.keys(RBAC_PII_POLICY),
  ...Object.keys(ROLE_LABELS),
  ...FinQLQuerySpecSchema.options.map((option) => option.shape.kind.value),
  ...EstateIncludeFieldSchema.options,
  ...MOCK_TICKETS.map((ticket) => JSON.stringify(ticket)),
];

describe('KYB removal from the shared contract', () => {
  it('scans a non-empty set of shared source files', () => {
    expect(sharedSourceFiles.length).toBeGreaterThanOrEqual(8);
  });

  it.each(scannedFiles.map((file) => [relative(REPO_ROOT, file), file]))(
    '%s contains no KYB remnant',
    (_label, file) => {
      expect(readFileSync(file, 'utf8')).not.toMatch(KYB_REMNANT);
    },
  );

  // Feature: b1-shared-contract-sqlite, Property 4: No KYB identifier survives in the exported shared contract
  // **Validates: Requirements 1.1, 1.6, 4.1, 4.2**
  it('Property 4: no sampled exported runtime value matches the KYB remnant regex', () => {
    expect(Object.keys(RBAC_PII_POLICY)).toHaveLength(3);
    expect(Object.keys(ROLE_LABELS)).toHaveLength(2);
    expect(FinQLQuerySpecSchema.options).toHaveLength(4);
    fc.assert(
      fc.property(fc.constantFrom(...exportedRuntimeValues), (value) => {
        expect(value).not.toMatch(KYB_REMNANT);
      }),
      { numRuns: 200 },
    );
  });
});
