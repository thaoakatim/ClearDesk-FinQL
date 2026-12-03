import { describe, expect, it } from 'vitest';
import { bannedTermsIn } from './helpers/banned-terms';
// Client unit tests test pure client modules on purpose (same approach as tests/client-navigation.test.ts): relative
// imports because the server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import { buildTraceModel, type TraceModel, type TraceNode } from '../src/client/components/trace/trace-model';
// eslint-disable-next-line no-restricted-imports
import { buildNodeFacts } from '../src/client/components/trace/trace-facts';
// eslint-disable-next-line no-restricted-imports
import { describeNodeMeaning } from '../src/client/components/trace/trace-narrative';
// eslint-disable-next-line no-restricted-imports
import { relatedAuditLogs } from '../src/client/components/trace/trace-related';
// eslint-disable-next-line no-restricted-imports
import { formatClock } from '../src/client/components/trace/trace-time';
import {
  PB1_STEP4_END,
  T0,
  at,
  lookup,
  makeApproval,
  makeAudit,
  makeDetail,
  makeHandoff,
  makeStep,
  pb1Completed,
  pb1Opening,
  pb1Rollback,
  pb1WaitingForCustomer,
} from './helpers/trace-fixtures';

/**
 * The detail panel of a card (plan 05, task 4): which Audit log rows belong to it, the facts it lists, and the sentence
 * that says what the card is.
 */

const NOW = T0 + PB1_STEP4_END + 125_000;

function find(model: TraceModel, id: string): TraceNode {
  const found = model.nodes.find((n) => n.id === id);
  if (!found) throw new Error(`no card ${id}`);
  return found;
}

describe('the Audit log rows of a card', () => {
  it('finds the rows that name the job, the signed decision and the customer link', () => {
    const detail = pb1WaitingForCustomer();
    detail.auditLogs = [
      makeAudit('FINQL_EXECUTED', 800, { task_id: 'TSK-A0000001', actor_type: 'WORKER_FINQL', actor_id: 'worker-01' }),
      makeAudit('DECISION_BRIEF_READY', 2_950, { task_id: 'TSK-A0000002', actor_type: 'AGENT_1', actor_id: 'agent-copilot-synthesis' }),
      makeAudit('HUMAN_APPROVED', 194_910, { actor_type: 'HUMAN_STAFF', actor_id: 'staff-cskh_tier1', detail_json: { approvalId: 'APR-T0000001' } }),
      makeAudit('HANDOFF_TTL_EXPIRED', 5_000_000, { actor_type: 'TTL_REAPER', actor_id: 'ttl-reaper', detail_json: { handoff_id: 'HND-T1' } }),
    ];
    const model = buildTraceModel(detail, { now: NOW });
    expect(relatedAuditLogs(find(model, 'task:TSK-A0000001'), detail).map((l) => l.action)).toEqual(['FINQL_EXECUTED']);
    expect(relatedAuditLogs(find(model, 'task:TSK-A0000002'), detail).map((l) => l.action)).toEqual(['DECISION_BRIEF_READY']);
    expect(relatedAuditLogs(find(model, 'approval:APR-T0000001'), detail).map((l) => l.action)).toEqual(['HUMAN_APPROVED']);
    expect(relatedAuditLogs(find(model, 'handoff:HND-T1'), detail).map((l) => l.action)).toEqual(['HANDOFF_TTL_EXPIRED']);
  });

  it('gives the rows of a rollback to the step that failed, the steps that were undone and the undo, not to the rest', () => {
    const detail = pb1Rollback();
    const model = buildTraceModel(detail, { now: T0 + 999_999 });
    for (const id of ['step:STP-03RUN-T1', 'step:STP-01RUN-T1', 'step:STP-02RUN-T1', 'undo:STP-01RUN-T1', 'undo:STP-02RUN-T1', 'steps:STP-04RUN-T1']) {
      expect(relatedAuditLogs(find(model, id), detail).map((l) => l.action), id).toEqual(['SAGA_ROLLED_BACK']);
    }
    expect(relatedAuditLogs(find(model, 'task:TSK-A0000001'), detail)).toEqual([]);
    expect(relatedAuditLogs(find(model, 'approval:APR-T0000001'), detail)).toEqual([]);
  });

  it('gives the rows a step wrote while it ran to that step', () => {
    const detail = makeDetail({
      playbook: 'PLAYBOOK_2_RECONCILE',
      status: 'COMPLETED',
      tasks: [lookup('TSK-B1', 0, 500)],
      approvals: [makeApproval('APR-B1', 'APPROVED', 5_000)],
      sagaSteps: [
        makeStep(1, 'SUCCEEDED', 'CONFIRM_FAKE_BILL_NO_CORE_WRITE', { started_at: at(5_100), completed_at: at(5_300) }),
        makeStep(2, 'SUCCEEDED', 'AUDIT_AND_CLOSE_TICKET', { started_at: at(5_300), completed_at: at(5_400) }),
      ],
      auditLogs: [
        makeAudit('FAKE_BILL_CONFIRMED', 5_200),
        makeAudit('RECONCILE_CASE_CLOSED', 5_350),
        makeAudit('SOMETHING_ELSE', 9_000),
      ],
    });
    const model = buildTraceModel(detail, { now: T0 + 20_000 });
    expect(relatedAuditLogs(find(model, 'step:STP-01RUN-T1'), detail).map((l) => l.action)).toEqual(['FAKE_BILL_CONFIRMED']);
    expect(relatedAuditLogs(find(model, 'step:STP-02RUN-T1'), detail).map((l) => l.action)).toEqual(['RECONCILE_CASE_CLOSED']);
  });

  it('lists the rows oldest first, once each', () => {
    const detail = pb1Rollback();
    detail.auditLogs = [
      makeAudit('SAGA_ROLLED_BACK', 195_700, { task_id: null, detail_json: { approvalId: 'APR-T0000001' } }),
      makeAudit('HUMAN_APPROVED', 194_910, { actor_type: 'HUMAN_STAFF', detail_json: { approvalId: 'APR-T0000001' } }),
    ];
    const model = buildTraceModel(detail, { now: T0 + 999_999 });
    expect(relatedAuditLogs(find(model, 'approval:APR-T0000001'), detail).map((l) => l.action)).toEqual(['HUMAN_APPROVED', 'SAGA_ROLLED_BACK']);
  });
});

describe('the facts of a card', () => {
  const detail = pb1WaitingForCustomer();
  const model = buildTraceModel(detail, { now: NOW });
  const facts = (id: string) => Object.fromEntries(buildNodeFacts(find(model, id), detail, NOW).map((f) => [f.label, f]));

  it('lists the code first, in the code font, so a person can quote it', () => {
    const list = buildNodeFacts(find(model, 'task:TSK-A0000001'), detail, NOW);
    expect(list[0]).toEqual({ label: 'Mã', value: 'TSK-A0000001', mono: true });
  });

  it('says what a lookup is, who did it, when it started, how long it took, how many tries and why it started', () => {
    const f = facts('task:TSK-A0000001');
    expect(f['Loại'].value).toBe('Tác vụ của hệ thống (tra cứu dữ liệu)');
    expect(f['Ai làm'].value).toBe('Hệ thống');
    expect(f['Bắt đầu lúc'].value).toBe(formatClock(at(0)));
    expect(f['Kết thúc lúc'].value).toBe(formatClock(at(800)));
    expect(f['Thời gian xử lý'].value).toBe('0,8 giây');
    expect(f['Số lần thử'].value).toBe('1 lần');
    expect(f['Bắt đầu vì'].value).toBe('Chạy ngay khi ticket được tạo.');
  });

  it('names who signed a decision, with the role, and how long they were waited for', () => {
    const f = facts('approval:APR-T0000001');
    expect(f['Ai làm'].value).toBe('Nguyễn Thu Trang (HTKH tuyến dưới)');
    expect(f['Đã chờ trước khi xảy ra'].value).toBe('3 phút 12 giây');
    // A decision is instant: it has no processing time of its own.
    expect(f['Thời gian xử lý']).toBeUndefined();
  });

  it('says how long the customer has waited so far and until when the link is good', () => {
    const f = facts('handoff:HND-T1');
    expect(f['Bắt đầu chờ lúc'].value).toBe(formatClock(at(195_900 + 400)));
    expect(f['Đã chờ đến nay'].value).toBe('2 phút 5 giây');
    expect(f['Liên kết có hiệu lực đến'].value).toBe(formatClock(at(PB1_STEP4_END + 30 * 60 * 1000)));
  });

  it('lists a step with its long name and what undoes it, and the steps that did not start one by one', () => {
    const step = facts('step:STP-04RUN-T1');
    expect(step['Việc của bước'].value).toBe('Chuẩn bị ví mới, tạo liên kết cho khách xác thực SĐT mới');
    expect(step['Nếu bước sau lỗi'].value).toBe('Hệ thống hoàn lại bằng cách: đưa ví mới về như ban đầu');
    const group = facts('steps:STP-05RUN-T1');
    expect(group['Các bước'].items).toEqual([
      'Bước 5: Gắn số điện thoại mới và mở ví mới',
      'Bước 6: Đóng ví cũ',
      'Bước 7: Ghi Audit log và đóng ticket',
    ]);
  });

  it('describes a link to another ticket by its workflow and its state', () => {
    const parent = makeDetail({
      status: 'ESCALATED_SCAM',
      tasks: pb1Opening(),
      childRuns: [{ run_id: 'RUN-CH', playbook_type: 'PLAYBOOK_3_SCAM_FREEZE', status: 'WAITING_HUMAN', trigger_source: 'ESCALATED_FROM_ATO', created_at: at(900) }],
    });
    const linkModel = buildTraceModel(parent, { now: T0 + 60_000 });
    const list = Object.fromEntries(buildNodeFacts(find(linkModel, 'run:RUN-CH'), parent, T0 + 60_000).map((f) => [f.label, f.value]));
    expect(list['Quy trình']).toBe('Chặn tiền lừa đảo');
    expect(list['Trạng thái ticket đó']).toBe('Chờ ký duyệt');
    expect(list['Chuyển cấp lúc']).toBe(formatClock(at(900)));
    expect(list['Ai làm']).toBeUndefined();
  });

  it('shows how many wrong tries a locked customer link had', () => {
    const locked = pb1WaitingForCustomer();
    locked.customerHandoff = makeHandoff('LOCKED_FRAUD', PB1_STEP4_END + 1_800_000, { failed_attempts: 3 });
    const lockedModel = buildTraceModel(locked, { now: NOW });
    const list = Object.fromEntries(buildNodeFacts(find(lockedModel, 'handoff:HND-T1'), locked, NOW).map((f) => [f.label, f.value]));
    expect(list['Khách nhập sai']).toBe('3 lần');
  });

  it('uses plain words in every label, and puts a code only in the rows that are codes', () => {
    for (const fixture of [pb1WaitingForCustomer(), pb1Completed(), pb1Rollback()]) {
      const m = buildTraceModel(fixture, { now: NOW });
      for (const node of m.nodes) {
        for (const fact of buildNodeFacts(node, fixture, NOW)) {
          expect(bannedTermsIn(fact.label), `${node.label}: ${fact.label}`).toEqual([]);
          if (fact.mono) continue;
          const text = [fact.value, ...(fact.items ?? [])].join(' ');
          expect(bannedTermsIn(text), `${node.label}: ${text}`).toEqual([]);
          expect(text, `${node.label}: ${text}`).not.toMatch(/\b(?:TSK|STP|APR|RUN|HND)-|\bERR_/);
        }
      }
    }
  });
});

describe('what a card is, in one sentence', () => {
  it('has a plain sentence for every card of every fixture, with no code and no banned word', () => {
    for (const fixture of [pb1WaitingForCustomer(), pb1Completed(), pb1Rollback()]) {
      const m = buildTraceModel(fixture, { now: NOW });
      for (const node of m.nodes) {
        const text = describeNodeMeaning(node);
        expect(text.length, node.label).toBeGreaterThan(10);
        expect(bannedTermsIn(text), `${node.label}: ${text}`).toEqual([]);
        expect(text, `${node.label}: ${text}`).not.toMatch(/\b(?:TSK|STP|APR|RUN|HND)-|\bERR_/);
      }
    }
  });

  it('says that a lookup only reads, that an OCR reading is only a suggestion, and what each decision did', () => {
    const m = buildTraceModel(pb1WaitingForCustomer(), { now: NOW });
    expect(describeNodeMeaning(find(m, 'task:TSK-A0000001'))).toContain('chỉ đọc dữ liệu, không sửa gì');
    expect(describeNodeMeaning(find(m, 'task:TSK-A0000002'))).toContain('đã che thông tin cá nhân');
    expect(describeNodeMeaning(find(m, 'approval:APR-T0000001'))).toContain('hệ thống bắt đầu thực hiện');
    expect(describeNodeMeaning(find(m, 'handoff:HND-T1'))).toContain('30 phút');
    expect(describeNodeMeaning(find(m, 'steps:STP-05RUN-T1'))).toContain('chưa đến lượt');
    const rolledBack = buildTraceModel(pb1Rollback(), { now: T0 + 999_999 });
    expect(describeNodeMeaning(find(rolledBack, 'steps:STP-04RUN-T1'))).toContain('không chạy');
    expect(describeNodeMeaning(find(rolledBack, 'undo:STP-02RUN-T1'))).toContain('hoàn lại bước 2');
  });
});
