/**
 * Preventive NĐ 13/2023/NĐ-CP Ticket-Bound Scope Guard.
 *
 * Every FinQL query runs inside an active ticket. The authorized scope is the ticket
 * subject's customer (all CIFs, accounts, phones, CCCD/CMND, names and owned txns), plus:
 *   - PB2 tickets/runs: RECONCILE may target any txn not owned by a sensitive-flagged account.
 *   - PB3 tickets/runs: accounts within 4 money-trail hops of the customer (sensitive accounts
 *     are never added and never expanded).
 *
 * Two checks, one alert:
 *   - PRE_READ:  every identifier in the AST must be in scope.
 *   - POST_READ: every account the adapter returned must be in scope (FUZZY can over-match).
 * Either violation writes exactly one SOC_INSIDER_THREAT_ALERT per task and throws
 * ERR_FINQL_OUT_OF_TICKET_SCOPE; the raw result is discarded and never persisted.
 */
import type Database from 'better-sqlite3';
import type {
  ActorRole,
  EstateAuditResult,
  IdentityClusterResult,
  MoneyTrailGraph,
  PlaybookType,
  Transaction3WayResult,
} from '@shared/types';
import type { IFintechCoreAdapter } from '@server/adapter/interface';
import { appendAuditLog, hasAuditActionForTask } from '@server/db/repositories/audit.repo';
import { getRun, getTicket } from '@server/db/repositories/workflow.repo';
import { FinQLError } from './lexer';
import type { FinQLAst } from './parser';
import { maskNationalId, maskPhone } from './pii-masker';

export const SOC_INSIDER_THREAT_ALERT = 'SOC_INSIDER_THREAT_ALERT';
const MAX_TRAIL_SCOPE_HOPS = 4;

export interface FinQLExecutionContext {
  sessionId: string;
  ticketId: string;
  runId: string;
  taskId: string;
  actorRole: ActorRole;
  actorId: string;
}

export interface TicketScope {
  ticketId: string;
  runId: string;
  subjectRefId: string;
  ticketPlaybook: PlaybookType;
  runPlaybook: PlaybookType;
  /** PB2: RECONCILE may look up any non-sensitive txn. */
  allowNonSensitiveTxnLookup: boolean;
  /** Accounts owned by the ticket subject's customer (before PB3 expansion). */
  customerAccountIds: ReadonlySet<string>;
  cifIds: ReadonlySet<string>;
  /** Customer accounts plus PB3 money-trail expansion. */
  accountIds: ReadonlySet<string>;
  phones: ReadonlySet<string>;
  nationalIds: ReadonlySet<string>;
  /** Normalized (diacritics stripped, lowercase). */
  fullNames: readonly string[];
  txnIds: ReadonlySet<string>;
  sensitive: {
    accountIds: ReadonlySet<string>;
    txnIds: ReadonlySet<string>;
    /** Every sensitive identifier (account, CIF, phone, national ID, txn), normalized. */
    all: ReadonlySet<string>;
  };
}

export interface AttemptedTarget {
  field: string;
  value: string;
}

export type ScopeCheckResult =
  | { ok: true }
  | { ok: false; attemptedTargets: AttemptedTarget[]; isSensitiveTarget: boolean };

/** Typed adapter output, so the post-read check can inspect every returned account. */
export type FinQLReadResult =
  | { kind: 'IDENTITY_CLUSTER'; result: IdentityClusterResult }
  | { kind: 'RECONCILE_TXN'; result: Transaction3WayResult }
  | { kind: 'TRACE_MONEY_TRAIL'; result: MoneyTrailGraph }
  | { kind: 'AUDIT_ESTATE_CLAIM'; result: EstateAuditResult };

// -----------------------------------------------------------------------------
// Normalization helpers
// -----------------------------------------------------------------------------

function normId(value: string): string {
  return value.trim().toUpperCase();
}

function normDigits(value: string): string {
  return value.trim().replace(/[\s.-]/g, '');
}

function normName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// -----------------------------------------------------------------------------
// Scope resolution
// -----------------------------------------------------------------------------

async function expandMoneyTrailScope(
  adapter: IFintechCoreAdapter,
  roots: Iterable<string>,
  sensitiveAccountIds: ReadonlySet<string>,
): Promise<Set<string>> {
  const reached = new Set<string>(roots);
  let frontier = [...reached].filter((id) => !sensitiveAccountIds.has(id));
  for (let hop = 0; hop < MAX_TRAIL_SCOPE_HOPS && frontier.length > 0; hop++) {
    const next: string[] = [];
    for (const accountId of frontier) {
      const graph = await adapter.traceMoneyTrail(accountId, 1, 1440);
      for (const edge of graph.edges) {
        const target = edge.to_account_id;
        // Sensitive accounts never enter scope through the trail, and are never expanded.
        if (reached.has(target) || sensitiveAccountIds.has(target)) continue;
        reached.add(target);
        next.push(target);
      }
    }
    frontier = next;
  }
  return reached;
}

export async function resolveTicketScope(
  db: Database.Database,
  adapter: IFintechCoreAdapter,
  ctx: FinQLExecutionContext,
): Promise<TicketScope> {
  const ticket = getTicket(db, ctx.sessionId, ctx.ticketId);
  const run = getRun(db, ctx.sessionId, ctx.runId);
  if (!ticket || !run || run.ticket_id !== ticket.ticket_id) {
    // Fail closed: without an active ticket there is no authorized scope.
    throw new FinQLError(
      'ERR_FINQL_OUT_OF_TICKET_SCOPE',
      `ERR_FINQL_OUT_OF_TICKET_SCOPE: no active ticket context for run "${ctx.runId}".`,
    );
  }

  const [subject, sensitive] = await Promise.all([
    adapter.resolveSubjectScope(ticket.subject_ref_id),
    adapter.listSensitiveIdentifiers(),
  ]);

  const sensitiveAccountIds = new Set(sensitive.accountIds.map(normId));
  const customerAccountIds = new Set(subject.accountIds.map(normId));
  const isPb = (pb: PlaybookType) => ticket.playbook_type === pb || run.playbook_type === pb;

  const accountIds = isPb('PLAYBOOK_3_SCAM_FREEZE')
    ? await expandMoneyTrailScope(adapter, customerAccountIds, sensitiveAccountIds)
    : new Set(customerAccountIds);

  return {
    ticketId: ticket.ticket_id,
    runId: run.run_id,
    subjectRefId: normId(subject.subjectRefId),
    ticketPlaybook: ticket.playbook_type,
    runPlaybook: run.playbook_type,
    allowNonSensitiveTxnLookup: isPb('PLAYBOOK_2_RECONCILE'),
    customerAccountIds,
    cifIds: new Set(subject.cifIds.map(normId)),
    accountIds,
    phones: new Set(subject.phones.map(normDigits)),
    nationalIds: new Set(subject.nationalIds.map(normDigits)),
    fullNames: subject.fullNames.map(normName),
    txnIds: new Set(subject.txnIds.map(normId)),
    sensitive: {
      accountIds: sensitiveAccountIds,
      txnIds: new Set(sensitive.txnIds.map(normId)),
      all: new Set([
        ...sensitive.accountIds.map(normId),
        ...sensitive.cifIds.map(normId),
        ...sensitive.txnIds.map(normId),
        ...sensitive.phones.map(normDigits),
        ...sensitive.nationalIds.map(normDigits),
      ]),
    },
  };
}

// -----------------------------------------------------------------------------
// Checks (pure)
// -----------------------------------------------------------------------------

function isSensitiveValue(scope: TicketScope, value: string): boolean {
  return scope.sensitive.all.has(normId(value)) || scope.sensitive.all.has(normDigits(value));
}

function buildResult(scope: TicketScope, violations: AttemptedTarget[]): ScopeCheckResult {
  if (violations.length === 0) return { ok: true };
  return {
    ok: false,
    attemptedTargets: violations,
    isSensitiveTarget: violations.some((v) => isSensitiveValue(scope, v.value)),
  };
}

function isSubjectRef(scope: TicketScope, value: string): boolean {
  return normId(value) === scope.subjectRefId;
}

function isIdentityPredicateInScope(
  scope: TicketScope,
  pred: Extract<FinQLAst, { kind: 'IDENTITY_CLUSTER' }>['matchPredicates'][number],
): boolean {
  if (isSubjectRef(scope, pred.value)) return true;
  switch (pred.field) {
    case 'cif_id':
      return scope.cifIds.has(normId(pred.value));
    case 'phone':
      return scope.phones.has(normDigits(pred.value));
    case 'national_id': {
      const v = normDigits(pred.value);
      if (pred.op === '=') return scope.nationalIds.has(v);
      return [...scope.nationalIds].some((id) => id.includes(v) || v.includes(id));
    }
    case 'full_name': {
      const v = normName(pred.value);
      return scope.fullNames.some((name) => name.includes(v));
    }
  }
}

export function checkPreRead(ast: FinQLAst, scope: TicketScope): ScopeCheckResult {
  const violations: AttemptedTarget[] = [];
  switch (ast.kind) {
    case 'IDENTITY_CLUSTER':
      // Every predicate must be in scope, whatever the combinator: an out-of-scope
      // value in an AND clause still works as a lookup oracle.
      for (const pred of ast.matchPredicates) {
        if (!isIdentityPredicateInScope(scope, pred)) {
          violations.push({ field: pred.field, value: pred.value.trim() });
        }
      }
      break;

    case 'RECONCILE_TXN': {
      const txnId = normId(ast.transactionId);
      const inCustomerScope = scope.txnIds.has(txnId) || isSubjectRef(scope, txnId);
      const allowed = scope.allowNonSensitiveTxnLookup
        ? inCustomerScope || !scope.sensitive.txnIds.has(txnId)
        : inCustomerScope;
      if (!allowed) violations.push({ field: 'txn_id', value: ast.transactionId.trim() });
      break;
    }

    case 'TRACE_MONEY_TRAIL':
      if (!scope.accountIds.has(normId(ast.sourceAccountId)) && !isSubjectRef(scope, ast.sourceAccountId)) {
        violations.push({ field: 'account_id', value: ast.sourceAccountId.trim() });
      }
      break;

    case 'AUDIT_ESTATE_CLAIM': {
      const ref = ast.nationalIdOrCif;
      const allowed =
        isSubjectRef(scope, ref) || scope.cifIds.has(normId(ref)) || scope.nationalIds.has(normDigits(ref));
      if (!allowed) violations.push({ field: 'national_id_or_cif', value: ref.trim() });
      break;
    }
  }
  return buildResult(scope, violations);
}

export function checkPostRead(read: FinQLReadResult, scope: TicketScope): ScopeCheckResult {
  const violations: AttemptedTarget[] = [];
  const seen = new Set<string>();
  const requireAccount = (accountId: string) => {
    const id = normId(accountId);
    if (seen.has(id)) return;
    seen.add(id);
    if (!scope.accountIds.has(id) && !isSubjectRef(scope, id)) {
      violations.push({ field: 'account_id', value: accountId });
    }
  };

  switch (read.kind) {
    case 'IDENTITY_CLUSTER':
      for (const cifId of read.result.matchedCifIds) {
        const id = normId(cifId);
        if (!scope.cifIds.has(id) && !isSubjectRef(scope, id) && !seen.has(id)) {
          seen.add(id);
          violations.push({ field: 'cif_id', value: cifId });
        }
      }
      for (const acc of read.result.accounts) requireAccount(acc.account_id);
      break;

    case 'RECONCILE_TXN':
      if (read.result.reconciliationStatus === 'FOUND') {
        const owner = normId(read.result.record.account_id);
        const allowed = scope.allowNonSensitiveTxnLookup
          ? scope.customerAccountIds.has(owner) || !scope.sensitive.accountIds.has(owner)
          : scope.accountIds.has(owner);
        if (!allowed) violations.push({ field: 'account_id', value: read.result.record.account_id });
      }
      break;

    case 'TRACE_MONEY_TRAIL':
      requireAccount(read.result.rootAccountId);
      for (const edge of read.result.edges) {
        requireAccount(edge.from_account_id);
        requireAccount(edge.to_account_id);
      }
      for (const w of read.result.wallets ?? []) {
        requireAccount(w.account_id);
      }
      break;

    case 'AUDIT_ESTATE_CLAIM':
      for (const ob of read.result.obligations) requireAccount(ob.account_id);
      for (const txn of read.result.postDateTransactions) requireAccount(txn.account_id);
      break;
  }
  return buildResult(scope, violations);
}

// -----------------------------------------------------------------------------
// Masking for the alert (CSKH_TIER1 can read the audit feed)
// -----------------------------------------------------------------------------

/**
 * Masks phone and CCCD/CMND values; opaque system IDs (ACC-*, CIF-*, TXN-*) stay readable.
 * Names are left as typed, matching RBAC_PII_POLICY (no role masks full_name).
 */
export function maskAttemptedValue(field: string, value: string): string {
  const v = value.trim();
  if (field === 'phone') return maskPhone(v);
  if (field === 'national_id') return maskNationalId(v);
  // Digit-shaped values (phone/CCCD typed into another field). Dashes are excluded so
  // ISO dates such as EFFECTIVE_DATE "2026-11-18" stay readable.
  if (/^\+?\d[\d\s.]*$/.test(v)) {
    const digits = v.replace(/\D/g, '');
    if (digits.length >= 7) {
      return digits.length === 10 || digits.length === 11 ? maskPhone(v) : maskNationalId(v);
    }
  }
  return v;
}

/** Masks phone/CCCD string literals inside a FinQL query before it is written to the audit log. */
export function maskFinqlLiterals(query: string): string {
  return query
    .replace(
      /\b(phone|national_id)(\s+FUZZY\s+|\s*=\s*)"([^"]*)"/gi,
      (_m, field: string, op: string, value: string) =>
        `${field}${op}"${maskAttemptedValue(field.toLowerCase(), value)}"`,
    )
    .replace(/"(\+?\d[\d\s.]{6,})"/g, (_m, value: string) => `"${maskAttemptedValue('', value)}"`);
}

// -----------------------------------------------------------------------------
// Violation: exactly one SOC alert per task, then throw
// -----------------------------------------------------------------------------

export interface ScopeViolationInput {
  ctx: FinQLExecutionContext;
  scope: TicketScope;
  ast: FinQLAst;
  compiledFinql: string;
  violation: Extract<ScopeCheckResult, { ok: false }>;
  phase: 'PRE_READ' | 'POST_READ';
}

export function raiseScopeViolation(db: Database.Database, input: ScopeViolationInput): never {
  const { ctx, scope, ast, violation, phase } = input;
  const maskedTargets = violation.attemptedTargets.map((t) => ({
    field: t.field,
    value: maskAttemptedValue(t.field, t.value),
  }));

  // Check-then-append inside one IMMEDIATE transaction: a re-run of the same task
  // (lease recovery, retry) can never add a second alert row.
  db.transaction(() => {
    if (hasAuditActionForTask(db, ctx.sessionId, ctx.taskId, SOC_INSIDER_THREAT_ALERT)) return;
    appendAuditLog(db, {
      sessionId: ctx.sessionId,
      runId: ctx.runId,
      taskId: ctx.taskId,
      actorType: 'WORKER_FINQL',
      actorId: 'finql-scope-guard',
      action: SOC_INSIDER_THREAT_ALERT,
      detail: {
        regulation: 'NĐ 13/2023/NĐ-CP',
        error_code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE',
        phase,
        actor_id: ctx.actorId,
        actor_role: ctx.actorRole,
        ticket_id: scope.ticketId,
        run_id: scope.runId,
        ticket_subject_ref: maskAttemptedValue('', scope.subjectRefId),
        finql_kind: ast.kind,
        attempted_target: maskedTargets,
        is_sensitive_target: violation.isSensitiveTarget,
        compiled_finql: maskFinqlLiterals(input.compiledFinql),
      },
    });
  }).immediate();

  const targetsText = maskedTargets.map((t) => `${t.field}=${t.value}`).join(', ');
  throw new FinQLError(
    'ERR_FINQL_OUT_OF_TICKET_SCOPE',
    `ERR_FINQL_OUT_OF_TICKET_SCOPE: query target outside ticket ${scope.ticketId} scope (${targetsText}). ` +
      `Blocked ${phase === 'PRE_READ' ? 'before' : 'after'} the Sandbox read; ${SOC_INSIDER_THREAT_ALERT} logged.`,
  );
}
