import type { MoneyTrailEdge, MoneyTrailGraph } from '@shared/types';

/**
 * Pure model of the PB3 money trail used by `MoneyTrailGraphPanel` and `FreezeScopePanel`.
 * The client cannot import `@server/engine/policy-engine`, so the freeze-target rule is recomputed here
 * from the same data: flagged accounts of the trace, never the traced root (the victim), never an
 * `is_sensitive_flagged` account. The server Saga applies the authoritative filter again before it writes.
 */

/** Risk score from which a target wallet counts as high risk (same threshold as the policy text). */
export const HIGH_RISK_THRESHOLD = 75;

/**
 * Sensitive demo accounts the client knows by name (the seeded VIP wallet). The money-trail payload does not
 * carry `is_sensitive_flagged`; the scope guard keeps such accounts out of PB3 traces and the Saga re-checks them.
 */
export const KNOWN_SENSITIVE_ACCOUNT_IDS: readonly string[] = ['ACC-VIP-999'];

const idKey = (id: string): string => id.trim().toUpperCase();

export interface TrailNode {
  id: string;
  /** Masked or unmasked holder name from `graph.wallets`, or null when absent. */
  holderName: string | null;
  /** Masked or unmasked phone from `graph.wallets`, or null when absent. */
  phone: string | null;
  /** Hops from the root following the money direction. Nodes the root cannot reach sit one column after the deepest one. */
  depth: number;
  isRoot: boolean;
  flagged: boolean;
  /** Highest `target_risk_score` of an edge pointing at the node; null for nodes nothing flows into. */
  riskScore: number | null;
  /** True when flagged or `riskScore >= HIGH_RISK_THRESHOLD`. */
  highRisk: boolean;
  incoming: MoneyTrailEdge[];
  outgoing: MoneyTrailEdge[];
  receivedVnd: number;
}

export interface TrailModel {
  nodes: TrailNode[];
  /** Number of columns (hop levels) of the layout. */
  columns: number;
}

/** Human-readable wallet label ("Trần T** B**" or fallback to account id). */
export function walletDisplayName(node: Pick<TrailNode, 'id' | 'holderName'>): string {
  return node.holderName ? node.holderName : node.id;
}

/** Last 3 digits of phone ("···789") when available. */
export function walletPhoneSuffix(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\s+/g, '');
  return digits.length >= 3 ? `···${digits.slice(-3)}` : null;
}

/** Short Vietnamese role for graph node caption. */
export function walletRoleShort(node: Pick<TrailNode, 'isRoot' | 'depth'>): string {
  if (node.isRoot) return 'Ví nạn nhân';
  return `Ví nhận tầng ${node.depth}`;
}

/** Nodes of the graph with depth, risk and adjacency. Order: root first, then first appearance in `edges`. */
export function buildTrailModel(
  graph: Pick<MoneyTrailGraph, 'rootAccountId' | 'edges' | 'flaggedAccountIds' | 'wallets'>,
): TrailModel {
  const edges = graph.edges ?? [];
  const flagged = new Set((graph.flaggedAccountIds ?? []).map(idKey));
  const rootKey = graph.rootAccountId ? idKey(graph.rootAccountId) : '';
  const walletMap = new Map(
    (graph.wallets ?? []).map((w) => [idKey(w.account_id), { holderName: w.holder_name, phone: w.phone }]),
  );

  const display = new Map<string, string>();
  const remember = (id: string) => {
    if (!display.has(idKey(id))) display.set(idKey(id), id);
  };
  if (graph.rootAccountId) remember(graph.rootAccountId);
  for (const edge of edges) {
    remember(edge.from_account_id);
    remember(edge.to_account_id);
  }
  for (const id of graph.flaggedAccountIds ?? []) remember(id);

  // Breadth-first depth from the root along the money direction.
  const depth = new Map<string, number>();
  if (rootKey) {
    depth.set(rootKey, 0);
    const queue = [rootKey];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      for (const edge of edges) {
        if (idKey(edge.from_account_id) !== current) continue;
        const next = idKey(edge.to_account_id);
        if (!depth.has(next)) {
          depth.set(next, (depth.get(current) ?? 0) + 1);
          queue.push(next);
        }
      }
    }
  }
  const deepest = Math.max(0, ...depth.values());
  const hasUnreached = [...display.keys()].some((key) => !depth.has(key));

  const nodes: TrailNode[] = [...display.entries()].map(([key, id]) => {
    const incoming = edges.filter((e) => idKey(e.to_account_id) === key);
    const outgoing = edges.filter((e) => idKey(e.from_account_id) === key);
    const riskScore = incoming.length > 0 ? Math.max(...incoming.map((e) => e.target_risk_score)) : null;
    const isFlagged = flagged.has(key);
    const walletInfo = walletMap.get(key);
    return {
      id,
      holderName: walletInfo?.holderName ?? null,
      phone: walletInfo?.phone ?? null,
      depth: depth.get(key) ?? deepest + 1,
      isRoot: key === rootKey,
      flagged: isFlagged,
      riskScore,
      highRisk: key !== rootKey && (isFlagged || (riskScore !== null && riskScore >= HIGH_RISK_THRESHOLD)),
      incoming,
      outgoing,
      receivedVnd: incoming.reduce((sum, e) => sum + e.amount_vnd, 0),
    };
  });

  nodes.sort((a, b) => Number(b.isRoot) - Number(a.isRoot));
  return { nodes, columns: (hasUnreached ? deepest + 1 : deepest) + 1 };
}

export interface ExcludedTarget {
  id: string;
  reason: 'ROOT_VICTIM' | 'SENSITIVE';
}

export interface FreezeScope {
  /** Accounts the emergency freeze would lock (FROZEN_OUTBOUND), highest risk first. */
  targets: TrailNode[];
  /** Accounts that are in the trace or flagged but must never be frozen. */
  excluded: ExcludedTarget[];
}

/**
 * Freeze scope from the trace: flagged ids minus the root and minus sensitive accounts.
 * `sensitiveAccountIds` defaults to `KNOWN_SENSITIVE_ACCOUNT_IDS`.
 */
export function deriveFreezeScope(
  graph: Pick<MoneyTrailGraph, 'rootAccountId' | 'edges' | 'flaggedAccountIds'>,
  sensitiveAccountIds: readonly string[] = KNOWN_SENSITIVE_ACCOUNT_IDS,
): FreezeScope {
  const { nodes } = buildTrailModel(graph);
  const byKey = new Map(nodes.map((n) => [idKey(n.id), n]));
  const rootKey = graph.rootAccountId ? idKey(graph.rootAccountId) : '';
  const sensitive = new Set(sensitiveAccountIds.map(idKey));

  const targets: TrailNode[] = [];
  const excluded: ExcludedTarget[] = [];
  const seen = new Set<string>();

  if (rootKey && byKey.has(rootKey)) excluded.push({ id: (byKey.get(rootKey) as TrailNode).id, reason: 'ROOT_VICTIM' });

  for (const raw of graph.flaggedAccountIds ?? []) {
    const key = idKey(raw);
    if (seen.has(key) || key === rootKey) continue;
    seen.add(key);
    const node = byKey.get(key);
    if (sensitive.has(key)) {
      excluded.push({ id: raw, reason: 'SENSITIVE' });
    } else if (node) {
      targets.push(node);
    }
  }

  targets.sort((a, b) => (b.riskScore ?? -1) - (a.riskScore ?? -1));
  return { targets, excluded };
}
