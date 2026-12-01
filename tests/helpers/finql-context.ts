import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { PlaybookType, ScenarioId, StaffRole } from '@shared/types';
import { SCENARIO_DEFINITIONS } from '@server/adapter/sandbox/scenarios';
import { insertRun, insertTicket } from '@server/db/repositories/workflow.repo';
import type { FinQLExecutionContext } from '@server/finql/executor';

export interface TicketRun {
  sessionId: string;
  ticketId: string;
  runId: string;
}

function shortId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

/** Inserts a ticket + root run for one of the 8 sandbox scenarios. */
export function createScenarioTicketRun(db: Database.Database, sessionId: string, scenarioId: ScenarioId): TicketRun {
  const scenario = SCENARIO_DEFINITIONS[scenarioId];
  const ticketId = shortId('TKT');
  const runId = shortId('RUN');
  const now = new Date().toISOString();
  insertTicket(db, {
    sessionId,
    ticketId,
    channel: scenario.channel,
    severity: scenario.severity,
    playbookType: scenario.playbook,
    status: 'WAITING_HUMAN',
    subjectRefId: scenario.subjectRefId,
    title: scenario.title,
    description: scenario.description,
    createdAt: now,
  });
  insertRun(db, {
    sessionId,
    runId,
    ticketId,
    playbookType: scenario.playbook,
    triggerSource: `SCENARIO:${scenarioId}`,
    initiatedRole: 'CSKH_TIER1',
    status: 'WAITING_HUMAN',
    createdAt: now,
  });
  return { sessionId, ticketId, runId };
}

/** Child run on the parent's ticket, like `/runs/:runId/escalate-scam`. */
export function createChildRun(
  db: Database.Database,
  parent: TicketRun,
  playbookType: PlaybookType = 'PLAYBOOK_3_SCAM_FREEZE',
): TicketRun {
  const runId = shortId('RUN');
  insertRun(db, {
    sessionId: parent.sessionId,
    runId,
    ticketId: parent.ticketId,
    playbookType,
    triggerSource: 'ESCALATED_FROM_ATO',
    initiatedRole: 'CSKH_TIER1',
    status: 'WAITING_HUMAN',
    parentRunId: parent.runId,
    createdAt: new Date().toISOString(),
  });
  return { ...parent, runId };
}

export function finqlContext(
  ticketRun: TicketRun,
  opts: { taskId?: string; actorRole?: StaffRole; actorId?: string } = {},
): FinQLExecutionContext {
  const actorRole = opts.actorRole ?? 'CSKH_TIER1';
  return {
    sessionId: ticketRun.sessionId,
    ticketId: ticketRun.ticketId,
    runId: ticketRun.runId,
    taskId: opts.taskId ?? shortId('TSK'),
    actorRole,
    actorId: opts.actorId ?? `staff-${actorRole.toLowerCase()}`,
  };
}
