#!/usr/bin/env node
/**
 * Functional smoke test of a running ClearDesk FinQL (P7).
 *
 *   node scripts/smoke-live.mjs https://cleardesk-finql.duckdns.org [--rate-limit]
 *
 * Uses two fresh demo sessions (synthetic data, expire with SESSION_TTL_HOURS) and only public API
 * calls, so it runs the same against Live, a local `npm start`, or a test server. Prints a PASS/FAIL
 * table; exit code 1 when any check fails. `--rate-limit` also sends 41 scenario injects to prove the
 * 40/10 min session limit (each inject is one AI call, so it is off by default).
 */
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const SEED_CCCD = '079201004512'; // CIF-1001's synthetic CCCD in the sandbox seed

function newSessionId(label) {
  return `smoke-${label}-${crypto.randomUUID()}`;
}

function client(baseUrl) {
  const base = baseUrl.replace(/\/+$/, '');
  return async function call(method, path, { session, role = 'CSKH_TIER1', body, headers = {} } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(session ? { 'X-Demo-Session': session, 'X-Actor-Role': role } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, body: json, text };
  };
}

class CheckFailure extends Error {}

function expect(condition, message) {
  if (!condition) throw new CheckFailure(message);
}

/** Runs every check; returns one row per check. Never throws for a failing check. */
export async function runSmoke(baseUrl, options = {}) {
  const call = client(baseUrl);
  const results = [];
  const check = async (name, fn) => {
    const started = Date.now();
    try {
      const detail = await fn();
      results.push({ name, ok: true, ms: Date.now() - started, detail: detail ?? '' });
    } catch (err) {
      results.push({ name, ok: false, ms: Date.now() - started, detail: err instanceof Error ? err.message : String(err) });
    }
  };

  const sid = newSessionId('a');
  const other = newSessionId('b');
  const inject = async (scenario, session = sid) => {
    const res = await call('POST', `/api/sandbox/inject/${scenario}`, { session });
    expect(res.status === 201, `inject ${scenario} → HTTP ${res.status}`);
    return res.body;
  };
  const approve = (session, runId, role, decision, idempotencyKey = `smoke:${runId}:${decision}:${crypto.randomUUID()}`) =>
    call('POST', `/api/runs/${runId}/approve`, { session, role, body: { decision, idempotencyKey } });

  await check('GET /api/health → ok, worker running', async () => {
    const res = await call('GET', '/api/health');
    expect(res.status === 200 && res.body?.status === 'ok', `HTTP ${res.status} ${res.body?.status ?? ''}`);
    expect(res.body?.checks?.backgroundWorker === 'running', 'background worker not running');
    return `aiProviderChain=${(res.body?.checks?.aiProviderChain ?? []).join('>')}`;
  });

  await check('GET /robots.txt → 200', async () => {
    const res = await call('GET', '/robots.txt');
    expect(res.status === 200, `HTTP ${res.status}`);
  });

  let cleanRunId = null;
  await check('FinQL Console: DELETE → ERR_FINQL_MUTATION_FORBIDDEN', async () => {
    cleanRunId = (await inject('duplicate-clean')).runId;
    const res = await call('POST', '/api/finql/execute', { session: sid, body: { runId: cleanRunId, query: 'DELETE FROM wallet_accounts' } });
    expect(res.body?.task?.error_code === 'ERR_FINQL_MUTATION_FORBIDDEN', `got ${res.body?.task?.error_code ?? res.status}`);
  });

  await check('NĐ 13/2023: ACC-VIP-999 → ERR_FINQL_OUT_OF_TICKET_SCOPE + SOC_INSIDER_THREAT_ALERT', async () => {
    expect(cleanRunId, 'no run');
    const res = await call('POST', '/api/finql/execute', {
      session: sid,
      body: { runId: cleanRunId, query: 'TRACE MONEY_TRAIL FROM ACCOUNT "ACC-VIP-999" DEPTH 1 HOPS WITHIN LAST 15 MINUTES' },
    });
    expect(res.body?.task?.error_code === 'ERR_FINQL_OUT_OF_TICKET_SCOPE', `got ${res.body?.task?.error_code ?? res.status}`);
    const detail = await call('GET', `/api/runs/${cleanRunId}`, { session: sid });
    expect((detail.body?.auditLogs ?? []).some((a) => a.action === 'SOC_INSIDER_THREAT_ALERT'), 'no SOC_INSIDER_THREAT_ALERT');
  });

  await check('Mask-on-Read: Tier 1 sees CCCD masked, Tier 2 sees it unmasked', async () => {
    const tier1 = await call('GET', `/api/runs/${cleanRunId}`, { session: sid, role: 'CSKH_TIER1' });
    const tier2 = await call('GET', `/api/runs/${cleanRunId}`, { session: sid, role: 'RISK_OPS_TIER2' });
    expect(tier1.status === 200 && !tier1.text.includes(SEED_CCCD), 'Tier 1 response contains the raw CCCD');
    expect(tier2.status === 200 && tier2.text.includes(SEED_CCCD), 'Tier 2 response lacks the raw CCCD');
  });

  await check('Session isolation: another session gets 404 for this run', async () => {
    const res = await call('GET', `/api/runs/${cleanRunId}`, { session: other });
    expect(res.status === 404, `HTTP ${res.status}`);
  });

  let handoffToken = null;
  await check('Approve twice with the same key → one Saga (deduplicated)', async () => {
    const key = `smoke:${cleanRunId}:dup`;
    const first = await approve(sid, cleanRunId, 'CSKH_TIER1', 'APPROVED', key);
    const second = await approve(sid, cleanRunId, 'CSKH_TIER1', 'APPROVED', key);
    expect(first.status === 200 && first.body?.runStatus === 'WAITING_CUSTOMER', `first → ${first.status} ${first.body?.runStatus ?? ''}`);
    expect(second.status === 200 && second.body?.deduplicated === true, `second → ${second.status}`);
    handoffToken = first.body?.demoHandoffToken ?? null;
  });

  await check('Customer Handoff link opens without X-Demo-Session', async () => {
    expect(handoffToken, 'no demo handoff token');
    const res = await call('GET', `/api/handoff/${handoffToken}`);
    expect(res.status === 200 && res.body?.handoff?.status === 'PENDING', `HTTP ${res.status}`);
    expect(!res.text.includes(handoffToken), 'response echoes the token');
  });

  await check('saga-rollback-fault → ROLLED_BACK with a retry run', async () => {
    // Session B: in session A the same customer (CIF-1001) is already mid-consolidation.
    const { runId } = await inject('saga-rollback-fault', other);
    const res = await approve(other, runId, 'CSKH_TIER1', 'APPROVED');
    expect(res.body?.runStatus === 'ROLLED_BACK', `runStatus ${res.body?.runStatus ?? res.body?.error?.code ?? res.status}`);
    const detail = await call('GET', `/api/runs/${runId}`, { session: other });
    expect(detail.body?.retryRun?.run_id, 'no retry run');
    return `retry ${detail.body.retryRun.run_id} (${detail.body.retryRun.status})`;
  });

  await check('OCR sample → confirm → Tier 1 cannot sign Phase 2 (403), maker-checker', async () => {
    const { runId } = await inject('estate-phase2-notarized-settle');
    const read = await call('POST', `/api/runs/${runId}/vision`, {
      session: sid,
      body: { target: 'PB4_NOTARIZED', sampleId: 'notarized-estate-sample' },
    });
    expect(read.status === 201 && read.body?.taskId, `vision → HTTP ${read.status}`);
    const confirmed = await call('POST', `/api/runs/${runId}/vision/${read.body.taskId}/confirm`, {
      session: sid,
      body: { fields: read.body.fields },
    });
    expect(confirmed.status === 200, `confirm → HTTP ${confirmed.status} ${confirmed.body?.error?.code ?? ''}`);
    const submit = await approve(sid, runId, 'CSKH_TIER1', 'SUBMIT_TO_HQ_LEGAL');
    expect(submit.status === 200, `submit → HTTP ${submit.status} ${submit.body?.error?.code ?? ''}`);
    const sign = await approve(sid, runId, 'CSKH_TIER1', 'APPROVED');
    expect(sign.status === 403 && sign.body?.error?.code === 'ERR_ROLE_FORBIDDEN', `Tier 1 sign → HTTP ${sign.status}`);
    return `ocrMode=${read.body.ocrMode}`;
  });

  await check('SSE stream answers with ": connected"', async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/runs/${cleanRunId}/stream?session=${encodeURIComponent(sid)}&role=CSKH_TIER1`, {
        signal: controller.signal,
      });
      expect(res.status === 200, `HTTP ${res.status}`);
      expect((res.headers.get('content-type') ?? '').includes('text/event-stream'), 'not text/event-stream');
      const reader = res.body.getReader();
      const { value } = await reader.read();
      expect(new TextDecoder().decode(value).includes(': connected'), 'first frame is not ": connected"');
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  });

  await check('Audit hash chain of the session verifies', async () => {
    const res = await call('GET', '/api/audit/verify', { session: sid });
    expect(res.status === 200 && res.body?.valid === true, `HTTP ${res.status} valid=${res.body?.valid}`);
    return `${res.body.count} rows`;
  });

  if (options.rateLimit) {
    await check('Rate limit: the 41st inject of a session → 429', async () => {
      const limited = newSessionId('rl');
      for (let i = 0; i < 40; i++) {
        const res = await call('POST', '/api/sandbox/inject/duplicate-clean', { session: limited });
        expect(res.status === 201, `inject #${i + 1} → HTTP ${res.status}`);
      }
      const res = await call('POST', '/api/sandbox/inject/duplicate-clean', { session: limited });
      expect(res.status === 429, `inject #41 → HTTP ${res.status}`);
    });
  }

  return results;
}

function printTable(results) {
  const width = Math.max(...results.map((r) => r.name.length));
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(width)}  ${String(r.ms).padStart(5)}ms  ${r.detail}`);
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  return failed;
}

async function main() {
  const args = process.argv.slice(2);
  const baseUrl = args.find((a) => !a.startsWith('--'));
  if (!baseUrl) {
    console.error('Usage: node scripts/smoke-live.mjs <base-url> [--rate-limit]');
    process.exit(2);
  }
  const results = await runSmoke(baseUrl, { rateLimit: args.includes('--rate-limit') });
  process.exit(printTable(results) > 0 ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
