import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/types';
import { bannedTermsIn } from './helpers/banned-terms';
// Client unit tests test pure client modules on purpose (same approach as tests/client-navigation.test.ts): relative
// imports because the server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import { buildTraceModel, type TraceNode } from '../src/client/components/trace/trace-model';
// eslint-disable-next-line no-restricted-imports
import {
  TRACE_READING_GUIDE,
  currentBadgeLabel,
  describeNodeAria,
  describeNodeTiming,
  describeTrace,
  formatDuration,
} from '../src/client/components/trace/trace-narrative';
// eslint-disable-next-line no-restricted-imports
import { formatClock } from '../src/client/components/trace/trace-time';
// eslint-disable-next-line no-restricted-imports
import { lowerFirst, splitSentences } from '../src/client/components/trace/trace-text';
import {
  PB1_SIGNED,
  PB1_STEP4_END,
  T0,
  at,
  lookup,
  makeApproval,
  makeDetail,
  makeHandoff,
  makeTask,
  pb1Completed,
  pb1Opening,
  pb1Rollback,
  pb1Steps,
  pb1WaitingForCustomer,
  synthesis,
} from './helpers/trace-fixtures';

/**
 * The words of the trace (plan 05, task 4): the length of time in a clerk's words, the two lines of time on a card, and
 * the paragraphs that tell the story of a ticket. A person reads these, so they hold no code and none of the words the
 * plan replaced.
 */

const NOW_WAITING = T0 + PB1_STEP4_END + 125_000;

/** Codes a person must never meet inside a sentence. */
const CODE_PATTERN = /\b(?:TSK|STP|APR|RUN|TKT|HND|AUD)-[A-Za-z0-9-]+|\bERR_[A-Z0-9_]+|[A-Z]+_[A-Z0-9_]{3,}/;

function expectPlain(text: string): void {
  expect(bannedTermsIn(text), `banned word in: ${text}`).toEqual([]);
  expect(text, `a code inside: ${text}`).not.toMatch(CODE_PATTERN);
}

describe('formatDuration', () => {
  it.each([
    [0, 'dưới 0,1 giây'],
    [42, 'dưới 0,1 giây'],
    [99, 'dưới 0,1 giây'],
    [100, '0,1 giây'],
    [812, '0,8 giây'],
    [1000, '1 giây'],
    [1250, '1,3 giây'],
    [9_949, '9,9 giây'],
    [12_300, '12 giây'],
    [59_400, '59 giây'],
    [59_600, '1 phút'],
    [60_000, '1 phút'],
    [125_000, '2 phút 5 giây'],
    [192_000, '3 phút 12 giây'],
    [3_599_000, '59 phút 59 giây'],
    [3_600_000, '1 giờ'],
    [3_900_000, '1 giờ 5 phút'],
    [7_200_000, '2 giờ'],
    [86_400_000 + 1_800_000, '24 giờ 30 phút'],
  ])('%d ms reads "%s"', (ms, words) => {
    expect(formatDuration(ms)).toBe(words);
  });

  it('writes the decimal with a comma and never shows milliseconds', () => {
    for (const ms of [150, 1500, 2750, 8888]) {
      const text = formatDuration(ms);
      expect(text).toMatch(/^\d+(,\d)? giây$/);
      expect(text).not.toMatch(/ms|\./);
    }
  });

  it('reads 0 giây for what is not a length of time', () => {
    for (const value of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -5]) expect(formatDuration(value)).toBe('0 giây');
  });
});

describe('text helpers', () => {
  it('lowers the first letter of a name put in a sentence, except acronyms, mixed-case names and proper names', () => {
    expect(lowerFirst('Khóa ví cũ')).toBe('khóa ví cũ');
    expect(lowerFirst('Đóng ví cũ')).toBe('đóng ví cũ');
    expect(lowerFirst('HTKH tuyến dưới ký duyệt')).toBe('HTKH tuyến dưới ký duyệt');
    expect(lowerFirst('AI soạn tóm tắt')).toBe('AI soạn tóm tắt');
    expect(lowerFirst('FinQL Console')).toBe('FinQL Console');
    expect(lowerFirst('Risk Ops Hội sở ký duyệt')).toBe('Risk Ops Hội sở ký duyệt');
    expect(lowerFirst('')).toBe('');
  });

  it('splits advice into sentences where a capital letter, Vietnamese ones included, follows a full stop', () => {
    expect(splitSentences('Kiểm tra kết nối. Đợi vài giây rồi thử lại. Báo kỹ thuật.')).toEqual([
      'Kiểm tra kết nối.',
      'Đợi vài giây rồi thử lại.',
      'Báo kỹ thuật.',
    ]);
    expect(splitSentences('Nhập ngày, ví dụ 2026-11-18.')).toEqual(['Nhập ngày, ví dụ 2026-11-18.']);
  });
});

describe('the two lines of time on a card', () => {
  const model = buildTraceModel(pb1WaitingForCustomer(), { now: NOW_WAITING });
  const byLabel = (label: string): TraceNode => {
    const found = model.nodes.find((n) => n.label === label);
    if (!found) throw new Error(`no card "${label}"`);
    return found;
  };

  it('says when a job started and how long it took', () => {
    expect(describeNodeTiming(byLabel('Tra cứu: tìm ví cùng một chủ'))).toEqual({
      clock: formatClock(at(0)),
      span: 'Mất 0,8 giây',
    });
    expect(describeNodeTiming(byLabel('Bước 3: Hủy liên kết ngân hàng ví cũ')).span).toBe('Mất 0,4 giây');
  });

  it('says how long a person was waited for, not how long the click took', () => {
    expect(describeNodeTiming(byLabel('HTKH tuyến dưới ký duyệt'))).toEqual({
      clock: formatClock(at(PB1_SIGNED)),
      span: 'Chờ 3 phút 12 giây',
    });
  });

  it('counts an open wait against the clock it is given', () => {
    const customer = byLabel('Khách xác thực SĐT mới');
    expect(describeNodeTiming(customer, NOW_WAITING).span).toBe('Đã chờ 2 phút 5 giây');
    expect(describeNodeTiming(customer, NOW_WAITING + 60_000).span).toBe('Đã chờ 3 phút 5 giây');
  });

  it('says where a card that did not finish stands', () => {
    expect(describeNodeTiming(byLabel('Bước 5 đến 7'))).toEqual({ clock: '', span: 'Chưa đến lượt' });
    const rolledBack = buildTraceModel(pb1Rollback(), { now: T0 + 999_999 });
    const spans = Object.fromEntries(rolledBack.nodes.map((n) => [n.label, describeNodeTiming(n).span]));
    expect(spans['Bước 1: Khóa ví cũ']).toBe('Đã hoàn lại');
    expect(spans['Bước 3: Hủy liên kết ngân hàng ví cũ']).toBe('Lỗi sau 0,1 giây');
    expect(spans['Bước 4 đến 7']).toBe('Không thực hiện');
    expect(spans['Hoàn lại bước 2: hoàn số dư về ví cũ']).toBe('Mất dưới 0,1 giây');
    const running = buildTraceModel(
      makeDetail({ tasks: [lookup('TSK-R1', 0, 0, { status: 'RUNNING', completed_at: null })] }),
      { now: T0 + 3_000 },
    );
    expect(describeNodeTiming(running.nodes[0]).span).toBe('Đang chạy…');
  });

  it('writes a link to another ticket with its state', () => {
    const model2 = buildTraceModel(
      makeDetail({
        status: 'ESCALATED_SCAM',
        tasks: pb1Opening(),
        childRuns: [
          { run_id: 'RUN-CH', playbook_type: 'PLAYBOOK_3_SCAM_FREEZE', status: 'WAITING_HUMAN', trigger_source: 'ESCALATED_FROM_ATO', created_at: at(900) },
        ],
      }),
      { now: T0 + 60_000 },
    );
    const child = model2.nodes.find((n) => n.kind === 'CHILD_RUN');
    expect(child && describeNodeTiming(child)).toEqual({ clock: formatClock(at(900)), span: 'Chờ ký duyệt' });
  });

  it('gives a screen reader the name, the state, the time, the code and where the ticket is', () => {
    const customer = byLabel('Khách xác thực SĐT mới');
    const text = describeNodeAria(customer, model, NOW_WAITING);
    expect(text).toContain('Khách xác thực SĐT mới');
    expect(text).toContain('Đang chờ');
    expect(text).toContain('Đã chờ 2 phút 5 giây');
    expect(text).toContain('mã HND-T1');
    expect(text).toContain('đang ở đây');
    expect(describeNodeAria(byLabel('Bước 1: Khóa ví cũ'), model)).not.toContain('đang ở đây');
  });

  it('names the tag over the current card by whether the ticket goes on', () => {
    expect(currentBadgeLabel(model)).toBe('Đang ở đây');
    expect(currentBadgeLabel(buildTraceModel(pb1Completed(), { now: T0 + 999_999 }))).toBe('Hoàn tất ở đây');
    expect(currentBadgeLabel(buildTraceModel(pb1Rollback(), { now: T0 + 999_999 }))).toBe('Dừng ở đây');
  });
});

describe('the story of a ticket', () => {
  it('tells a ticket that waits for the customer: when it began, what each part took, who was waited for, where it is', () => {
    const model = buildTraceModel(pb1WaitingForCustomer(), { now: NOW_WAITING });
    const story = describeTrace(model);
    expect(story[0]).toBe(`Ticket được mở lúc ${formatClock(at(0))}. Tính đến lúc này đã chạy được 5 phút 21 giây.`);
    expect(story).toContain('Hệ thống tìm các ví cùng một chủ, mất 0,8 giây.');
    expect(story).toContain('AI soạn tóm tắt cho nhân viên, mất 2,1 giây.');
    expect(story).toContain(`HTKH tuyến dưới ký duyệt lúc ${formatClock(at(PB1_SIGNED))}, sau khi chờ 3 phút 12 giây.`);
    expect(story.some((p) => p.startsWith('Hệ thống thực hiện 4 bước liên tiếp (khóa ví cũ;') && p.endsWith('mất tổng cộng 1,3 giây.'))).toBe(true);
    expect(story).toContain('Khoảng chờ lâu nhất là trước khi HTKH tuyến dưới ký duyệt: 3 phút 12 giây.');
    expect(story[story.length - 1]).toBe(
      'Hiện đang chờ khách xác thực số điện thoại mới, đã chờ 2 phút 5 giây. Liên kết còn hiệu lực khoảng 27 phút 55 giây.',
    );
    story.forEach(expectPlain);
  });

  it('counts the wait against the clock it is given: the same data later reads a longer wait', () => {
    const model = buildTraceModel(pb1WaitingForCustomer(), { now: NOW_WAITING });
    expect(describeTrace(model, { now: NOW_WAITING + 60_000 }).pop()).toContain('đã chờ 3 phút 5 giây');
  });

  it('says the link ran out when the customer took more than 30 minutes (still open past the deadline)', () => {
    const model = buildTraceModel(pb1WaitingForCustomer(), { now: T0 + PB1_STEP4_END + 31 * 60_000 });
    expect(describeTrace(model).pop()).toContain('Liên kết đã quá hạn');
  });

  it('tells a finished ticket from the last step back to the start, and how long it all took', () => {
    const model = buildTraceModel(pb1Completed(), { now: T0 + 999_999 });
    const story = describeTrace(model);
    expect(story[0]).toBe(`Ticket được mở lúc ${formatClock(at(0))} và đã xử lý xong sau 6 phút 16 giây.`);
    expect(story).toContain('Khách xác thực số điện thoại mới sau khi chờ 3 phút.');
    expect(story[story.length - 1]).toMatch(/^Dấu vết kết thúc ở bước 7 \(ghi Audit log, đóng ticket\), lúc \d{2}:\d{2}:\d{2}\.$/);
    story.forEach(expectPlain);
  });

  it('tells a ticket that waits for staff, and who it waits for', () => {
    const waiting = describeTrace(buildTraceModel(makeDetail({ tasks: pb1Opening() }), { now: T0 + 2910 + 90_000 }));
    expect(waiting[waiting.length - 1]).toBe('Hiện đang chờ nhân viên ký duyệt, đã chờ 1 phút 30 giây.');
    const freeze = describeTrace(
      buildTraceModel(
        makeDetail({ playbook: 'PLAYBOOK_3_SCAM_FREEZE', tasks: [lookup('TSK-C1', 0, 500, {}, 'TRACE MONEY_TRAIL FROM "ACC-1" DEPTH 3 HOPS')] }),
        { now: T0 + 10_000 },
      ),
    );
    expect(freeze).toContain('Hệ thống truy vết dòng tiền, mất 0,5 giây.');
    expect(freeze[freeze.length - 1]).toBe('Hiện đang chờ Risk Ops Hội sở ký duyệt, đã chờ 9,5 giây.');
    [...waiting, ...freeze].forEach(expectPlain);
  });

  it('tells what failed, why, what the system undid and what to do, with no code in the sentences', () => {
    const model = buildTraceModel(pb1Rollback(), { now: T0 + 999_999 });
    const story = describeTrace(model);
    expect(story[0]).toBe(`Ticket được mở lúc ${formatClock(at(0))}. Quy trình dừng lại sau 3 phút 16 giây vì có sự cố.`);
    const failure = story.find((p) => p.startsWith('Bước 3 (hủy liên kết ngân hàng ví cũ) gặp sự cố lúc'));
    expect(failure).toBeDefined();
    expect(failure).toContain('Nguyên nhân: Ngân hàng liên kết không phản hồi kịp');
    // What the system did: the steps it undid, from the last back to the first, and the steps it did not run.
    expect(failure).toContain('Hệ thống đã tự hoàn lại 2 bước đã làm trước đó, từ bước sau về bước trước: hoàn số dư về ví cũ; mở khóa lại ví cũ.');
    expect(failure).toContain('4 bước còn lại (bước 4 đến 7) không được thực hiện.');
    // What to do, and the truth about the run: it is over and cannot be signed again.
    expect(failure).toContain('Việc nên làm: Kiểm tra kết nối với ngân hàng đối tác.');
    expect(failure).toContain('Lượt xử lý này đã dừng và không ký duyệt lại được.');
    expect(failure).toContain('Ticket hiện lại ở trạng thái "Chờ duyệt"');
    expect(story[story.length - 1]).toMatch(/^Dấu vết kết thúc ở việc hoàn lại bước 1 \(mở khóa lại ví cũ\)/);
    story.forEach(expectPlain);
    // The failure comes before where the ticket stands now.
    expect(story.indexOf(failure as string)).toBeLessThan(story.length - 1);
  });

  it('tells a customer link that ran out without naming the failing step', () => {
    const detail = makeDetail({
      status: 'ROLLED_BACK',
      tasks: pb1Opening(),
      approvals: [makeApproval('APR-T0000001', 'APPROVED', PB1_SIGNED)],
      sagaSteps: pb1Steps([
        { status: 'COMPENSATED', start: 195_000, end: 2_000_400 },
        { status: 'COMPENSATED', start: 195_300, end: 2_000_380 },
        { status: 'COMPENSATED', start: 195_500, end: 2_000_360 },
        { status: 'COMPENSATED', start: 195_900, end: 2_000_340 },
      ]),
      handoff: makeHandoff('EXPIRED', 1_996_300, { completed_at: at(2_000_320) }),
    });
    const story = describeTrace(buildTraceModel(detail, { now: T0 + 5_000_000 }));
    const failure = story.find((p) => p.startsWith('Liên kết dành cho khách hết hạn lúc'));
    expect(failure).toBeDefined();
    expect(failure).toContain('Khách không xác thực kịp trong 30 phút');
    expect(failure).toContain('Hệ thống đã tự hoàn lại 4 bước đã làm, từ bước sau về bước trước:');
    expect(failure).toContain('Liên hệ khách');
    story.forEach(expectPlain);
  });

  it('tells a lookup that was refused as a failure of that lookup, with the advice for it', () => {
    const refused: Task = lookup('TSK-F1', 0, 300, {
      status: 'FAILED_VALIDATION',
      error_code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE',
      error_message: 'out of scope',
    });
    const story = describeTrace(buildTraceModel(makeDetail({ tasks: [refused], status: 'INVESTIGATING' }), { now: T0 + 5_000 }));
    const failure = story.find((p) => p.includes('gặp sự cố'));
    expect(failure).toContain('Việc tra cứu: tìm ví cùng một chủ gặp sự cố');
    expect(failure).toContain('Lần chặn này đã được ghi vào Audit log');
    story.forEach(expectPlain);
  });

  it('mentions questions asked beside the main flow, and the tickets it was handed over to or from', () => {
    const side = lookup('TSK-SIDE', 50_000, 50_400, { input_payload: { source: 'COPILOT_CHAT' } });
    const model = buildTraceModel(
      makeDetail({
        status: 'ESCALATED_SCAM',
        tasks: [...pb1Opening(), side],
        childRuns: [
          { run_id: 'RUN-CH', playbook_type: 'PLAYBOOK_3_SCAM_FREEZE', status: 'WAITING_HUMAN', trigger_source: 'ESCALATED_FROM_ATO', created_at: at(900) },
        ],
      }),
      { now: T0 + 90_000 },
    );
    const story = describeTrace(model);
    expect(story).toContain('Ngoài luồng chính, có 1 lần hỏi thêm qua trợ lý hoặc FinQL Console.');
    expect(story.some((p) => p.startsWith('Ticket được chuyển cấp sang quy trình chặn tiền lừa đảo lúc'))).toBe(true);
    expect(story[story.length - 1]).toContain('đã chuyển cấp sang quy trình chặn tiền lừa đảo');
    story.forEach(expectPlain);

    const child = describeTrace(
      buildTraceModel(
        makeDetail({ runId: 'RUN-CH', playbook: 'PLAYBOOK_3_SCAM_FREEZE', parentRunId: 'RUN-T1', createdAt: 900, tasks: [lookup('TSK-C1', 900, 1900, {}, 'TRACE MONEY_TRAIL FROM "ACC-1" DEPTH 3 HOPS')] }),
        { now: T0 + 30_000 },
      ),
    );
    expect(child.some((p) => p.startsWith('Ticket này được chuyển cấp từ ticket gốc lúc'))).toBe(true);
    child.forEach(expectPlain);
  });

  it('says so when nothing was recorded yet', () => {
    const story = describeTrace(buildTraceModel(makeDetail({ status: 'INVESTIGATING' }), { now: T0 + 1000 }));
    expect(story).toEqual([`Ticket được mở lúc ${formatClock(at(0))}. Tính đến lúc này đã chạy được 1 giây.`, 'Chưa có việc nào được ghi lại cho ticket này.']);
  });

  it('reads an AI text that was replaced by a newer one as such', () => {
    const replaced = synthesis('TSK-S1', 'TSK-L1', 510, 2_000, { result_payload: { superseded: true } });
    const model = buildTraceModel(makeDetail({ tasks: [lookup('TSK-L1', 0, 500), replaced], status: 'WAITING_HUMAN' }), { now: T0 + 5_000 });
    expect(describeTrace(model)).toContain('AI soạn tóm tắt cho nhân viên, mất 1,5 giây (sau đó đã có bản mới thay thế).');
  });

  it('is built from one clock: the same model told twice reads the same', () => {
    const model = buildTraceModel(pb1Rollback(), { now: T0 + 999_999 });
    expect(describeTrace(model)).toEqual(describeTrace(model));
  });
});

describe('how to read the diagram', () => {
  it('is plain: no banned word, no code', () => {
    expect(TRACE_READING_GUIDE.length).toBeGreaterThanOrEqual(4);
    for (const line of TRACE_READING_GUIDE) expectPlain(line);
  });

  it('explains the arrows, the rows, the time on a card, the number on an arrow and the "Đang ở đây" card', () => {
    const text = TRACE_READING_GUIDE.join(' ');
    for (const word of ['Mũi tên', 'từ trái sang phải', 'Hệ thống, AI, Nhân viên hoặc Khách', 'giờ bắt đầu', '5 giây', 'Đang ở đây', 'màu đỏ']) {
      expect(text).toContain(word);
    }
  });
});

describe('a job nobody has named yet', () => {
  it('still reads in plain words', () => {
    const odd = makeTask({ task_id: 'TSK-ODD', task_type: 'POLICY_EVAL', created_at: at(0), started_at: at(0), completed_at: at(400) });
    const story = describeTrace(buildTraceModel(makeDetail({ tasks: [odd], status: 'INVESTIGATING' }), { now: T0 + 2_000 }));
    expect(story).toContain('Hệ thống kiểm tra điều kiện, mất 0,4 giây.');
    story.forEach(expectPlain);
  });
});
