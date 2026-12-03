import { describe, expect, it } from 'vitest';
import { PERMISSION_MATRIX } from '../src/shared/permissions';
import { ROLE_LABELS } from '../src/shared/types';
import { bannedTermsIn } from './helpers/banned-terms';
// Client unit tests test pure client modules on purpose, so the server/test import restriction is lifted for these
// imports. Relative paths because the server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import {
  CHAT_EXAMPLE_QUESTIONS,
  CHAT_FAILED_TEXT,
  CHAT_PROGRESS_TEXT,
  describeChatMessage,
} from '../src/client/components/copilot/chat-messages';
// eslint-disable-next-line no-restricted-imports
import { describeConsoleOutcome } from '../src/client/components/copilot/console-result';
// eslint-disable-next-line no-restricted-imports
import { DEFAULT_FINQL_QUERY, FINQL_QUICK_TESTS } from '../src/client/components/copilot/finql-quick-tests';
// eslint-disable-next-line no-restricted-imports
import { SCENARIO_OPTIONS } from '../src/client/components/hub/scenario-catalog';
// eslint-disable-next-line no-restricted-imports
import { TOUR_STEPS } from '../src/client/components/hub/tour-steps';
// eslint-disable-next-line no-restricted-imports
import {
  aiProviderName,
  describeAiChain,
  describeHealth,
  describeHeartbeatAge,
  type HealthChecks,
} from '../src/client/components/profile/health-summary';
// eslint-disable-next-line no-restricted-imports
import { ROLE_MASK_EXPLANATION, STAFF_ROLES, personaInitials } from '../src/client/components/profile/persona-info';
// eslint-disable-next-line no-restricted-imports
import { explainErrorCode, isKnownErrorCode } from '../src/client/lib/copy/error-explainer';
// eslint-disable-next-line no-restricted-imports
import { ROLE_NAMES, TAB_LABELS } from '../src/client/lib/copy/terms';

/** Words that belong to the code or to the data, never to the screen of a staff member. */
const CODE_WORDS = /DELETE|ACC-VIP|ERR_|wallet_accounts|cif_id|Saga|SOC_|PII_|session_id|Mask-on-Read|RBAC|_TIER|\bAST\b/;

describe('FinQL quick tests (the two safety buttons of the console)', () => {
  it('shows plain labels and keeps the queries the server receives', () => {
    expect(FINQL_QUICK_TESTS.delete.label).toBe('Thử chặn lệnh xóa dữ liệu');
    expect(FINQL_QUICK_TESTS.nd13.label).toBe('Thử xem dữ liệu ngoài ticket');
    expect(FINQL_QUICK_TESTS.delete.query).toBe('DELETE FROM wallet_accounts');
    expect(FINQL_QUICK_TESTS.nd13.query).toBe('FIND IDENTITY_CLUSTER MATCHING (cif_id = "ACC-VIP-999")');
    expect(FINQL_QUICK_TESTS.delete.expectedCode).toBe('ERR_FINQL_MUTATION_FORBIDDEN');
    expect(FINQL_QUICK_TESTS.nd13.expectedCode).toBe('ERR_FINQL_OUT_OF_TICKET_SCOPE');
    expect(DEFAULT_FINQL_QUERY.startsWith('FIND IDENTITY_CLUSTER')).toBe(true);
  });

  it('keeps the ids the hub and the guide use', () => {
    expect(Object.keys(FINQL_QUICK_TESTS)).toEqual(['delete', 'nd13']);
    for (const [id, test] of Object.entries(FINQL_QUICK_TESTS)) expect(test.id).toBe(id);
  });

  it('shows no code, table name, account id or banned word in a label or a description', () => {
    for (const test of Object.values(FINQL_QUICK_TESTS)) {
      for (const text of [test.label, test.description]) {
        expect(text, text).not.toMatch(CODE_WORDS);
        expect(bannedTermsIn(text), text).toEqual([]);
      }
    }
  });

  it('every refusal the buttons provoke has its own plain explanation', () => {
    for (const test of Object.values(FINQL_QUICK_TESTS)) expect(isKnownErrorCode(test.expectedCode)).toBe(true);
  });
});

describe('FinQL Console result', () => {
  it('explains a refusal with explainErrorCode and keeps the code as a small reference', () => {
    for (const test of Object.values(FINQL_QUICK_TESTS)) {
      const view = describeConsoleOutcome({ ok: false, code: test.expectedCode, message: 'server text that must not be shown' });
      const explanation = explainErrorCode(test.expectedCode);
      expect(view.tone).toBe('danger');
      expect(view.title).toBe(explanation.cause);
      expect(view.nextStep).toBe(explanation.nextStep);
      expect(view.reference).toBe(test.expectedCode);
      expect(`${view.title} ${view.nextStep}`).not.toContain('server text');
    }
  });

  it('says in words why the delete command and the out-of-ticket search were refused', () => {
    const del = describeConsoleOutcome({ ok: false, code: 'ERR_FINQL_MUTATION_FORBIDDEN', message: '' });
    expect(del.title).toContain('chỉ cho phép đọc');
    const scope = describeConsoleOutcome({ ok: false, code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE', message: '' });
    expect(scope.title).toContain('ngoài phạm vi của ticket');
    expect(scope.nextStep).toContain('Audit log');
  });

  it('keeps the sentence of a code the explainer does not know, and falls back to the general text without one', () => {
    const withMessage = describeConsoleOutcome({ ok: false, code: 'ERR_NETWORK', message: ' Không gửi được yêu cầu tới máy chủ. ' });
    expect(withMessage.title).toBe('Không gửi được yêu cầu tới máy chủ.');
    expect(withMessage.nextStep).toBe(explainErrorCode('ERR_NETWORK').nextStep);
    expect(withMessage.reference).toBe('ERR_NETWORK');

    const withoutMessage = describeConsoleOutcome({ ok: false, code: 'ERR_SOMETHING_NEW', message: '   ' });
    expect(withoutMessage.title).toBe(explainErrorCode('ERR_SOMETHING_NEW').cause);
  });

  it('reports a command that ran with its status in words and the task id as the reference', () => {
    const done = describeConsoleOutcome({ ok: true, taskId: 'TSK-1A2B3C4D', status: 'SUCCEEDED' });
    expect(done.tone).toBe('success');
    expect(done.title).toBe('Lệnh đã chạy xong');
    expect(done.detail).toContain('Trạng thái: Xong.');
    expect(done.detail).toContain('Tasks & Audit log');
    expect(done.nextStep).toBeNull();
    expect(done.reference).toBe('TSK-1A2B3C4D');
    expect(done.detail).not.toContain('SUCCEEDED');

    const bare = describeConsoleOutcome({ ok: true, taskId: null, status: null });
    expect(bare.detail).not.toContain('Trạng thái');
    expect(bare.reference).toBeNull();
  });

  it('shows no banned word', () => {
    const views = [
      describeConsoleOutcome({ ok: true, taskId: 'TSK-1', status: 'SUCCEEDED' }),
      ...Object.values(FINQL_QUICK_TESTS).map((t) => describeConsoleOutcome({ ok: false, code: t.expectedCode, message: '' })),
    ];
    for (const view of views) {
      expect(bannedTermsIn(`${view.title} ${view.detail} ${view.nextStep ?? ''}`)).toEqual([]);
    }
  });
});

describe('assistant chat messages', () => {
  const copilot = (text: string, stage?: string, failed?: boolean) => ({ sender: 'COPILOT' as const, text, stage, failed });

  it('passes the staff question through unchanged', () => {
    expect(describeChatMessage({ sender: 'USER', text: 'Khách này có mấy ví?' })).toEqual({
      text: 'Khách này có mấy ví?',
      pending: false,
      failed: false,
      code: null,
    });
  });

  it('replaces the server progress sentence by a plain progress line while the assistant works', () => {
    const serverText = 'Đang thực thi truy vấn Read-Only trên Sandbox...';
    for (const stage of ['GENERATING_SPEC', 'EXECUTING_FINQL', 'SYNTHESIZING']) {
      const view = describeChatMessage(copilot(serverText, stage));
      expect(view.pending).toBe(true);
      expect(view.failed).toBe(false);
      expect(view.text).toBe(CHAT_PROGRESS_TEXT[stage]);
      expect(view.text).not.toContain('Sandbox');
      expect(view.code).toBeNull();
    }
  });

  it('shows the answer as it is once the assistant is done', () => {
    const view = describeChatMessage(copilot('Khách có 2 ví.', 'COMPLETED'));
    expect(view).toEqual({ text: 'Khách có 2 ví.', pending: false, failed: false, code: null });
  });

  it('shows one plain sentence when the assistant could not answer, never the server detail', () => {
    const view = describeChatMessage(copilot('TypeError: cannot read properties of undefined', 'FAILED', true));
    expect(view.failed).toBe(true);
    expect(view.pending).toBe(false);
    expect(view.text).toBe(CHAT_FAILED_TEXT);
    expect(view.text).not.toContain('TypeError');
  });

  it('explains a refused request with explainErrorCode and keeps its code as a small reference', () => {
    const view = describeChatMessage(copilot('Bạn thao tác quá nhanh…: ...', 'ERR_RATE_LIMIT_SESSION', true));
    const explanation = explainErrorCode('ERR_RATE_LIMIT_SESSION');
    expect(view.failed).toBe(true);
    expect(view.text).toBe(`${explanation.cause} ${explanation.nextStep}`);
    expect(view.code).toBe('ERR_RATE_LIMIT_SESSION');
  });

  it('keeps the text of an error code the explainer does not know, with the code as a reference', () => {
    const view = describeChatMessage(copilot('Không gửi được yêu cầu tới máy chủ.', 'ERR_NETWORK', true));
    expect(view).toEqual({ text: 'Không gửi được yêu cầu tới máy chủ.', pending: false, failed: true, code: 'ERR_NETWORK' });
  });

  it('keeps a failed flag of an item without a stage', () => {
    expect(describeChatMessage(copilot('Lỗi.', undefined, true)).failed).toBe(true);
    expect(describeChatMessage(copilot('Ổn.', undefined)).failed).toBe(false);
  });

  it('writes the progress lines, the failure sentence and the example questions in plain words', () => {
    const texts = [...Object.values(CHAT_PROGRESS_TEXT), CHAT_FAILED_TEXT, ...CHAT_EXAMPLE_QUESTIONS];
    expect(CHAT_EXAMPLE_QUESTIONS.length).toBeGreaterThanOrEqual(2);
    for (const text of texts) {
      expect(bannedTermsIn(text), text).toEqual([]);
      expect(text, text).not.toMatch(CODE_WORDS);
      expect(text, text).not.toMatch(/FinQL|Read-Only|SSE|Zero-PII/);
    }
  });
});

describe('system health in plain words', () => {
  const healthy: HealthChecks = {
    database: 'connected',
    backgroundWorker: 'running',
    workerHeartbeatAgeMs: 120,
    aiProvider: 'bedrock',
    aiProviderConfigured: true,
    aiProviderChain: ['bedrock', 'gemini', 'fallback'],
    aiLastAnsweredBy: null,
  };

  it('reads the three checks as short sentences', () => {
    const [database, worker, ai] = describeHealth(healthy);
    expect(database).toMatchObject({ id: 'database', label: 'Cơ sở dữ liệu', value: 'Kết nối tốt', tone: 'success' });
    expect(worker).toMatchObject({ id: 'worker', label: 'Tiến trình nền', value: 'Đang chạy bình thường', tone: 'success' });
    expect(ai).toMatchObject({ id: 'ai', label: 'AI trả lời gần nhất', value: 'Chưa có câu trả lời nào', tone: 'neutral' });
    expect(ai.detail).toContain('Nova Lite → Gemini → AI dự phòng');
  });

  it('flags a lost database and a stalled background process', () => {
    const [database, worker] = describeHealth({ ...healthy, database: 'error', backgroundWorker: 'stalled', workerHeartbeatAgeMs: 9000 });
    expect(database).toMatchObject({ value: 'Mất kết nối', tone: 'danger' });
    expect(worker).toMatchObject({ value: 'Ngừng phản hồi', tone: 'danger' });
    expect(worker.detail).toContain('kỹ thuật');
  });

  it('names the AI that answered last, and warns when it was the backup', () => {
    const nova = describeHealth({ ...healthy, aiLastAnsweredBy: 'bedrock' })[2];
    expect(nova).toMatchObject({ label: 'AI trả lời gần nhất', value: 'Nova Lite', tone: 'success' });
    const gemini = describeHealth({ ...healthy, aiLastAnsweredBy: 'gemini' })[2];
    expect(gemini.value).toBe('Gemini');
    const backup = describeHealth({ ...healthy, aiLastAnsweredBy: 'fallback' })[2];
    expect(backup).toMatchObject({ value: 'AI dự phòng', tone: 'warning' });
  });

  it('names the providers as the rest of the screen does', () => {
    expect(aiProviderName('bedrock')).toBe('Nova Lite');
    expect(aiProviderName('gemini')).toBe('Gemini');
    expect(aiProviderName('fallback')).toBe('AI dự phòng');
    expect(aiProviderName('something-new')).toBe('AI dự phòng');
    expect(describeAiChain(healthy)).toBe('Nova Lite → Gemini → AI dự phòng');
    expect(describeAiChain({ ...healthy, aiProviderChain: undefined, aiProvider: 'fallback' })).toBe('AI dự phòng');
    expect(describeAiChain({ ...healthy, aiProviderChain: [] })).toBe('Nova Lite');
  });

  it('says how long ago the background process answered', () => {
    expect(describeHeartbeatAge(0)).toBe('vừa phản hồi');
    expect(describeHeartbeatAge(1499)).toBe('vừa phản hồi');
    expect(describeHeartbeatAge(4200)).toBe('phản hồi lần cuối cách đây 4 giây');
    expect(describeHeartbeatAge(Number.NaN)).toBe('vừa phản hồi');
  });

  it('shows no banned word and no code in any reading', () => {
    const readings = [
      ...describeHealth(healthy),
      ...describeHealth({ ...healthy, database: 'error', backgroundWorker: 'stalled', aiLastAnsweredBy: 'fallback' }),
      ...describeHealth({ ...healthy, aiLastAnsweredBy: 'bedrock' }),
    ];
    for (const item of readings) {
      for (const text of [item.label, item.value, item.detail]) {
        expect(bannedTermsIn(text), text).toEqual([]);
        expect(text, text).not.toMatch(/connected|running|stalled|WAL|SQLite|heartbeat|Worker|Provider/i);
      }
    }
  });
});

describe('the Tôi tab: roles', () => {
  it('names each role in plain words and explains what it sees of the personal data', () => {
    expect(STAFF_ROLES).toEqual(['CSKH_TIER1', 'RISK_OPS_TIER2']);
    for (const role of STAFF_ROLES) {
      expect(ROLE_LABELS[role].title).toBe(ROLE_NAMES[role]);
      const text = ROLE_MASK_EXPLANATION[role];
      expect(bannedTermsIn(text), text).toEqual([]);
      expect(text, text).not.toMatch(CODE_WORDS);
    }
    expect(ROLE_MASK_EXPLANATION.CSKH_TIER1).toContain('luôn được che');
    expect(ROLE_MASK_EXPLANATION.RISK_OPS_TIER2).toContain('Audit log');
  });

  it('keeps the initials of a name', () => {
    expect(personaInitials('Nguyễn Thu Trang')).toBe('NT');
    expect(personaInitials('  ')).toBe('?');
  });

  it('calls the reset of the test data the same thing on the button and in the list of permissions', () => {
    expect(PERMISSION_MATRIX.RESET_SANDBOX.label).toContain('dữ liệu thử nghiệm');
    expect(PERMISSION_MATRIX.RESET_SANDBOX.deniedReason).toContain('dữ liệu thử nghiệm');
  });
});

describe('the exam walkthrough (Hướng dẫn chấm thi)', () => {
  it('has the 5 steps with the same ids and the same actions as before', () => {
    expect(TOUR_STEPS.map((s) => s.id)).toEqual(['pb1-handoff', 'finql-blocks', 'persona-mask', 'pb4-phases', 'pb2-pb3']);
    expect(TOUR_STEPS.map((s) => s.action)).toEqual([
      { kind: 'scenarios' },
      { kind: 'finql', quickTest: 'delete' },
      { kind: 'profile' },
      { kind: 'scenarios' },
      { kind: 'scenarios' },
    ]);
    expect(new Set(TOUR_STEPS.map((s) => s.id)).size).toBe(5);
  });

  it('is written in plain words: no banned term, no code, no table name, no account id', () => {
    for (const step of TOUR_STEPS) {
      for (const text of [step.title, step.instruction, step.expected, step.actionLabel]) {
        expect(text.trim().length, step.id).toBeGreaterThan(0);
        expect(bannedTermsIn(text), `${step.id}: ${text}`).toEqual([]);
        expect(text, `${step.id}: ${text}`).not.toMatch(CODE_WORDS);
        expect(text, `${step.id}: ${text}`).not.toMatch(/\bNOT_FOUND|FROZEN_|CLOSED_ESTATE|SUSPENDED_|\bERR\b/);
      }
    }
  });

  it('quotes only names that exist on screen: sample tickets, test buttons and roles', () => {
    const sampleLabels = SCENARIO_OPTIONS.map((o) => o.label);
    const quoted = TOUR_STEPS.flatMap((s) => [...s.instruction.matchAll(/“([^”]+)”/g)].map((m) => m[1]));
    expect(quoted.length).toBeGreaterThan(5);
    const allowed = new Set<string>([
      ...sampleLabels,
      FINQL_QUICK_TESTS.delete.label,
      FINQL_QUICK_TESTS.nd13.label,
      ROLE_NAMES.CSKH_TIER1,
      ROLE_NAMES.RISK_OPS_TIER2,
      'Xem xét và ký duyệt',
      'Thực hiện và khách xác thực',
    ]);
    for (const name of quoted) expect(allowed.has(name), `“${name}” is not a name shown on screen`).toBe(true);
  });

  it('sends a judge to the places the steps talk about', () => {
    const [handoff, finql, roles, estate, bill] = TOUR_STEPS;
    expect(handoff.instruction).toContain('Hai ví cùng một người');
    expect(finql.instruction).toContain(`tab ${TAB_LABELS.FINQL_CHAT}`);
    expect(finql.instruction).toContain(FINQL_QUICK_TESTS.delete.label);
    expect(finql.instruction).toContain(FINQL_QUICK_TESTS.nd13.label);
    expect(roles.instruction).toContain(`tab ${TAB_LABELS.PROFILE}`);
    expect(roles.instruction).toContain(ROLE_NAMES.CSKH_TIER1);
    expect(roles.instruction).toContain(ROLE_NAMES.RISK_OPS_TIER2);
    expect(estate.instruction).toContain('Tạm khóa ví để bảo vệ di sản');
    expect(bill.instruction).toContain('Bill giả mạo, NAPAS quá hạn');
    expect(bill.instruction).toContain('Tiền lừa đảo qua 3 ví');
  });
});
