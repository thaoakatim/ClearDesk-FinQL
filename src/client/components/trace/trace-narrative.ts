// Relative on purpose: the trace modules are pure and loaded by the unit tests, whose tsconfig has no `@client/*` path.
import { compensationLabel, sagaStepLabel, sagaStepShortLabel } from '../../lib/copy/saga-labels';
import { runStatusInfo } from '../../lib/copy/status-labels';
import { DECISION_EFFECTS, FINQL_VERB_LABELS, type FinqlVerb } from '../../lib/copy/task-labels';
import { PLAYBOOK_NAMES } from '../../lib/copy/terms';
import { traceElapsedMs } from './trace-model';
import { explainFailure } from './trace-remedy';
import { lowerFirst } from './trace-text';
import { formatClock, formatDuration, span, toMs } from './trace-time';
import { TRACE_LANE_LABELS, TRACE_STATUS_LABELS, type TraceModel, type TraceNode } from './trace-types';

export { formatDuration } from './trace-time';

/**
 * The words of the trace diagram: what each card says about its time, and the paragraphs that tell the story of a ticket
 * to a person who has never seen the diagram ("Cách đọc sơ đồ này" and "Diễn biến của ticket này").
 *
 * Plain Vietnamese: no status code, no task type, no ERR_ code and no ticket, task or step id inside a sentence. The
 * codes belong to the detail panel of a card, where a person looks them up on purpose.
 */

/** A wait shorter than this is not worth saying. */
const WAIT_WORTH_SAYING_MS = 1000;
const LONG_WAIT_MS = 5000;

/* ------------------------------------------------------------------ how to read the diagram */

export const TRACE_READING_TITLE = 'Cách đọc sơ đồ này';

export const TRACE_READING_GUIDE: readonly string[] = [
  'Mỗi ô là một việc đã làm hoặc đang làm. Mũi tên chỉ chiều đi của dấu vết, từ trái sang phải.',
  'Mỗi hàng cho biết ai làm: Hệ thống, AI, Nhân viên hoặc Khách.',
  'Trong ô có tên việc, mã để tra cứu, giờ bắt đầu và thời gian xử lý. Với việc của nhân viên hoặc của khách, thời gian là thời gian đã chờ.',
  'Số trên mũi tên là thời gian chờ giữa hai việc. Chỉ có số khi phải chờ quá 5 giây.',
  'Ô có nhãn "Đang ở đây" là việc đang xử lý, hoặc việc vừa xong gần nhất. Ô màu đỏ là việc gặp sự cố: bấm vào để xem nguyên nhân và việc nên làm.',
];

export const TRACE_STORY_TITLE = 'Diễn biến của ticket này';

/** The tag over the current card: "Đang ở đây" while the ticket goes on, a past form once it has ended. */
export function currentBadgeLabel(model: TraceModel): string {
  if (!model.finished) return 'Đang ở đây';
  return model.run.status === 'COMPLETED' ? 'Hoàn tất ở đây' : 'Dừng ở đây';
}

/* ------------------------------------------------------------------ small helpers */

/** What a card is, as a phrase in the middle of a sentence ("bước 3 (hủy liên kết ngân hàng ví cũ)", "việc tra cứu..."). */
function phraseOf(node: TraceNode): string {
  switch (node.kind) {
    case 'SAGA_STEP':
      return node.meta.stepIndexes === undefined
        ? `bước ${node.meta.stepIndex} (${lowerFirst(sagaStepShortLabel(node.meta.actionName))})`
        : lowerFirst(node.label);
    case 'ROLLBACK':
      return `việc hoàn lại bước ${node.meta.stepIndex} (${lowerFirst(compensationLabel(node.meta.compensateAction))})`;
    case 'WAIT_CUSTOMER':
      return 'việc chờ khách xác thực số điện thoại mới';
    case 'HUMAN_DECISION':
      return lowerFirst(node.label);
    default:
      return `việc ${lowerFirst(node.label)}`;
  }
}

function waitedOf(node: TraceNode, now: number): number | null {
  return node.status === 'WAITING' ? span(toMs(node.startedAt), now) : node.waitedMs;
}

function byStart(a: TraceNode, b: TraceNode): number {
  const x = toMs(a.startedAt);
  const y = toMs(b.startedAt);
  if (x === y) return a.column - b.column;
  if (x === null) return 1;
  if (y === null) return -1;
  return x - y;
}

/* ------------------------------------------------------------------ one card */

export interface NodeTiming {
  /** The time of day the card started, "10:02:11"; empty when it has not started. */
  clock: string;
  /** What to say about its time: how long it took, how long it waited, or where it stands. */
  span: string;
}

/**
 * The two lines a card shows about time. A job says how long it ran; a staff decision or the customer says how long it
 * waited (the decision itself is instant); an open card says it is still going; a card that did not run says why.
 */
export function describeNodeTiming(node: TraceNode, now?: number): NodeTiming {
  const clock = node.startedAt ? formatClock(node.startedAt) : '';
  const clockNow = now ?? Date.now();

  if (node.kind === 'PARENT_RUN') return { clock, span: 'Đã chuyển cấp sang đây' };
  if (node.kind === 'CHILD_RUN') return { clock, span: runStatusInfo(node.meta.runStatus).label };

  switch (node.status) {
    case 'DONE': {
      if (node.kind === 'HUMAN_DECISION' || node.kind === 'WAIT_CUSTOMER') {
        const waited = node.waitedMs;
        return { clock, span: waited !== null && waited >= WAIT_WORTH_SAYING_MS ? `Chờ ${formatDuration(waited)}` : 'Quyết định ngay' };
      }
      return { clock, span: node.durationMs !== null ? `Mất ${formatDuration(node.durationMs)}` : 'Xong' };
    }
    case 'RUNNING':
      if (node.kind === 'ROLLBACK') return { clock, span: 'Đang hoàn lại…' };
      return { clock, span: node.meta.taskStatus === 'RETRYING' ? 'Đang thử lại…' : 'Đang chạy…' };
    case 'WAITING': {
      const waited = waitedOf(node, clockNow);
      return { clock, span: waited !== null ? `Đã chờ ${formatDuration(waited)}` : 'Đang chờ' };
    }
    case 'FAILED': {
      if (node.kind === 'WAIT_CUSTOMER') {
        return node.meta.handoffStatus === 'LOCKED_FRAUD'
          ? { clock, span: 'Bị khóa do nghi gian lận' }
          : { clock, span: node.waitedMs !== null ? `Hết hạn sau ${formatDuration(node.waitedMs)}` : 'Hết hạn' };
      }
      if (node.durationMs === null) return { clock, span: 'Gặp sự cố' };
      return { clock, span: node.durationMs < 100 ? 'Lỗi ngay' : `Lỗi sau ${formatDuration(node.durationMs)}` };
    }
    case 'ROLLED_BACK':
      return { clock, span: 'Đã hoàn lại' };
    case 'SKIPPED':
      return { clock: '', span: 'Không thực hiện' };
    case 'PENDING':
      return { clock: '', span: node.kind === 'TASK' ? 'Đang xếp hàng' : 'Chưa đến lượt' };
  }
}

/** What a screen reader says for a card: name, state, time and code, in one sentence group. */
export function describeNodeAria(node: TraceNode, model: TraceModel, now?: number): string {
  const timing = describeNodeTiming(node, now ?? model.now);
  const parts = [node.label, `do ${TRACE_LANE_LABELS[node.actor]} làm`, TRACE_STATUS_LABELS[node.status]];
  if (timing.clock) parts.push(`bắt đầu lúc ${timing.clock}`);
  parts.push(timing.span.replace(/…$/, ''));
  parts.push(`mã ${node.displayId}`);
  if (node.isCurrent) parts.push(currentBadgeLabel(model).toLocaleLowerCase('vi'));
  return parts.join(', ');
}

/* ------------------------------------------------------------------ the story of a ticket */

export interface DescribeContext {
  /** The clock in ms the open waits are counted against. Defaults to the clock of the model. */
  now?: number;
}

function startParagraph(model: TraceModel): string {
  const opened = `Ticket được mở lúc ${formatClock(model.startedAt)}`;
  const elapsed = traceElapsedMs(model);
  const took = elapsed === null ? null : formatDuration(elapsed);
  switch (model.run.status) {
    case 'COMPLETED':
      return took ? `${opened} và đã xử lý xong sau ${took}.` : `${opened} và đã xử lý xong.`;
    case 'ROLLED_BACK':
      return took ? `${opened}. Quy trình dừng lại sau ${took} vì có sự cố.` : `${opened}. Quy trình dừng lại vì có sự cố.`;
    case 'ESCALATED_SCAM':
      return took ? `${opened} và được chuyển cấp sang truy vết dòng tiền sau ${took}.` : `${opened} và được chuyển cấp sang truy vết dòng tiền.`;
    default:
      return took ? `${opened}. Tính đến lúc này đã chạy được ${took}.` : `${opened}.`;
  }
}

function tookText(node: TraceNode): string {
  return node.durationMs !== null && node.status === 'DONE' ? `, mất ${formatDuration(node.durationMs)}` : '';
}

function waitedText(node: TraceNode): string {
  return node.waitedMs !== null && node.waitedMs >= WAIT_WORTH_SAYING_MS ? `, sau khi chờ ${formatDuration(node.waitedMs)}` : '';
}

/** One sentence for a run of consecutive finished steps: how many, what they were, how long they took together. */
function stepsSentence(steps: readonly TraceNode[]): string {
  const first = steps[0];
  const last = steps[steps.length - 1];
  const total = span(toMs(first.startedAt), toMs(last.endedAt));
  const took = total !== null ? `, mất ${steps.length > 1 ? 'tổng cộng ' : ''}${formatDuration(total)}` : '';
  if (steps.length === 1) {
    return `Hệ thống thực hiện bước ${first.meta.stepIndex} (${lowerFirst(sagaStepShortLabel(first.meta.actionName))})${took}.`;
  }
  const names = steps.map((s) => lowerFirst(sagaStepShortLabel(s.meta.actionName)));
  // The names can hold a comma themselves ("gắn SĐT mới, mở ví mới"), so they are told apart with a semicolon.
  const what =
    steps.length <= 4 ? names.join('; ') : `từ bước ${first.meta.stepIndex} đến bước ${last.meta.stepIndex}`;
  return `Hệ thống thực hiện ${steps.length} bước liên tiếp (${what})${took}.`;
}

function sentenceFor(node: TraceNode): string | null {
  switch (node.kind) {
    case 'TASK': {
      if (node.meta.side === true || node.status !== 'DONE') return null;
      if (node.meta.taskType === 'VISION_FORENSICS') return `AI ${lowerFirst(node.label)}${tookText(node)}.`;
      if (node.meta.taskType === 'COPILOT_SYNTHESIS') {
        return `AI soạn tóm tắt cho nhân viên${tookText(node)}${node.meta.superseded === true ? ' (sau đó đã có bản mới thay thế)' : ''}.`;
      }
      const verb = node.meta.finqlVerb;
      const what = verb ? lowerFirst(FINQL_VERB_LABELS[verb]) : lowerFirst(node.label);
      return `Hệ thống ${what}${tookText(node)}.`;
    }
    case 'HUMAN_DECISION': {
      if (node.status !== 'DONE') return null;
      const at = `lúc ${formatClock(node.startedAt)}${waitedText(node)}`;
      if (node.meta.ocrConfirm === true) return `Nhân viên xác nhận kết quả OCR ${at}.`;
      const role = node.meta.approverRoleName ?? 'Nhân viên';
      switch (node.meta.decision) {
        case 'REJECTED':
          return `${role} từ chối ${at}.`;
        case 'ESCALATE_TO_RISK':
          return `${role} chuyển ticket lên Risk Ops Hội sở ${at}.`;
        case 'SUBMIT_TO_HQ_LEGAL':
          return `${role} trình hồ sơ lên Hội sở ký duyệt ${at}.`;
        default:
          return `${role} ký duyệt ${at}.`;
      }
    }
    case 'WAIT_CUSTOMER':
      return node.status === 'DONE'
        ? `Khách xác thực số điện thoại mới${node.waitedMs !== null ? ` sau khi chờ ${formatDuration(node.waitedMs)}` : ''}.`
        : null;
    case 'CHILD_RUN':
      return `Ticket được chuyển cấp sang quy trình ${(node.meta.playbook ? PLAYBOOK_NAMES[node.meta.playbook] : 'khác').toLocaleLowerCase('vi')} lúc ${formatClock(node.startedAt)}.`;
    case 'PARENT_RUN':
      return `Ticket này được chuyển cấp từ ticket gốc lúc ${formatClock(node.startedAt)}.`;
    default:
      return null;
  }
}

/** The sentences for everything that finished, in the order it happened, with consecutive steps joined into one. */
function milestones(model: TraceModel): string[] {
  const ordered = [...model.nodes].sort(byStart);
  const sentences: string[] = [];
  let steps: TraceNode[] = [];
  const flush = () => {
    if (steps.length > 0) sentences.push(stepsSentence(steps));
    steps = [];
  };
  for (const node of ordered) {
    if (node.kind === 'SAGA_STEP' && node.status === 'DONE' && node.meta.stepIndexes === undefined) {
      steps.push(node);
      continue;
    }
    flush();
    const text = sentenceFor(node);
    if (text) sentences.push(text);
  }
  flush();
  return sentences;
}

function longestWait(model: TraceModel): string | null {
  let best: TraceNode | null = null;
  for (const node of model.nodes) {
    if (node.status !== 'DONE' || node.waitedMs === null || node.waitedMs < LONG_WAIT_MS) continue;
    if (node.kind !== 'HUMAN_DECISION' && node.kind !== 'WAIT_CUSTOMER') continue;
    if (best === null || node.waitedMs > (best.waitedMs ?? 0)) best = node;
  }
  return best && best.waitedMs !== null
    ? `Khoảng chờ lâu nhất là trước khi ${lowerFirst(best.label)}: ${formatDuration(best.waitedMs)}.`
    : null;
}

function currentParagraph(model: TraceModel, now: number): string | null {
  const node = model.nodes.find((n) => n.id === model.currentNodeId);
  if (!node) return null;
  const label = lowerFirst(node.label);

  if (model.finished) {
    if (model.run.status === 'ESCALATED_SCAM') {
      return 'Ticket này đã chuyển cấp sang quy trình chặn tiền lừa đảo: các việc tiếp theo nằm ở ticket chuyển cấp.';
    }
    const at = node.endedAt ?? node.startedAt;
    return `Dấu vết kết thúc ở ${phraseOf(node)}${at ? `, lúc ${formatClock(at)}` : ''}.`;
  }

  const waited = waitedOf(node, now);
  const waitedPart = waited !== null ? `, đã chờ ${formatDuration(waited)}` : '';
  switch (node.status) {
    case 'WAITING': {
      if (node.kind === 'WAIT_CUSTOMER') {
        const expires = toMs(node.meta.expiresAt);
        const left = expires === null ? null : expires - now;
        const validity =
          left === null
            ? ''
            : left > 0
              ? ` Liên kết còn hiệu lực khoảng ${formatDuration(left)}.`
              : ' Liên kết đã quá hạn nên hệ thống sắp tự hoàn lại các bước đã làm.';
        return `Hiện đang chờ khách xác thực số điện thoại mới${waitedPart}.${validity}`;
      }
      if (node.meta.ocrConfirm === true) return `Hiện đang chờ nhân viên kiểm tra và xác nhận kết quả OCR${waitedPart}.`;
      return `Hiện đang chờ ${node.meta.waitingFor ?? 'nhân viên'} ký duyệt${waitedPart}.`;
    }
    case 'RUNNING': {
      if (node.kind === 'ROLLBACK') return 'Hiện hệ thống đang hoàn lại các bước đã làm.';
      if (node.kind === 'SAGA_STEP') return `Hiện đang thực hiện bước ${node.meta.stepIndex} (${lowerFirst(sagaStepShortLabel(node.meta.actionName))}).`;
      const ran = span(toMs(node.startedAt), now);
      return `Hiện đang làm việc: ${label}${ran !== null ? `, đã chạy ${formatDuration(ran)}` : ''}.`;
    }
    case 'PENDING':
      return `Hiện việc ${label} đang xếp hàng chờ đến lượt.`;
    default: {
      const at = node.endedAt ?? node.startedAt;
      return `Việc xong gần nhất là ${phraseOf(node)}${at ? `, lúc ${formatClock(at)}` : ''}.`;
    }
  }
}

/** What went wrong at a card, as one paragraph: which step, why, what the system did, what to do. */
function failureParagraph(node: TraceNode, model: TraceModel): string | null {
  const failure = explainFailure(node, model);
  if (!failure) return null;
  const clock = node.endedAt ?? node.startedAt;
  const when = clock ? ` lúc ${formatClock(clock)}` : '';
  let subject: string;
  if (node.kind === 'WAIT_CUSTOMER') {
    subject =
      node.meta.handoffStatus === 'LOCKED_FRAUD'
        ? 'Liên kết dành cho khách đã bị khóa vì khách nhập sai nhiều lần.'
        : `Liên kết dành cho khách hết hạn${when} mà khách chưa xác thực.`;
  } else {
    // "Bước 3 (hủy liên kết ngân hàng ví cũ) gặp sự cố lúc ..." / "Việc tra cứu: ... gặp sự cố lúc ...".
    const phrase = phraseOf(node);
    subject = `${phrase.charAt(0).toLocaleUpperCase('vi')}${phrase.slice(1)} gặp sự cố${when}.`;
  }
  return `${subject} Nguyên nhân: ${failure.cause} ${failure.whatHappened} Việc nên làm: ${failure.nextSteps.join(' ')}`;
}

/**
 * The story of a ticket in plain paragraphs, from the start to where it stands now: when it began, what each part took,
 * how long staff or the customer were waited for, where it is now, and, when something failed, which step, why, what the
 * system undid and what to do. No code (ticket, task, step or error id) appears in the sentences.
 */
export function describeTrace(model: TraceModel, ctx: DescribeContext = {}): string[] {
  const now = ctx.now ?? model.now;
  const paragraphs: string[] = [startParagraph(model)];

  if (model.nodes.length === 0) {
    paragraphs.push('Chưa có việc nào được ghi lại cho ticket này.');
    return paragraphs;
  }

  paragraphs.push(...milestones(model));

  const wait = longestWait(model);
  if (wait) paragraphs.push(wait);

  const side = model.nodes.filter((n) => n.kind === 'TASK' && n.meta.side === true).length;
  if (side > 0) paragraphs.push(`Ngoài luồng chính, có ${side} lần hỏi thêm qua trợ lý hoặc FinQL Console.`);

  // What went wrong comes before where the ticket stands, so the last words are about the present.
  for (const node of [...model.nodes].sort(byStart)) {
    if (node.status !== 'FAILED') continue;
    const text = failureParagraph(node, model);
    if (text) paragraphs.push(text);
  }

  const current = currentParagraph(model, now);
  if (current) paragraphs.push(current);

  return paragraphs;
}

/* ------------------------------------------------------------------ what a card is */

const FINQL_MEANING: Readonly<Record<FinqlVerb, string>> = {
  FIND_IDENTITY_CLUSTER: 'Hệ thống tìm các ví cùng một chủ để so sánh. Việc này chỉ đọc dữ liệu, không sửa gì.',
  RECONCILE_TXN: 'Hệ thống đối chiếu giao dịch với sổ cái, ngân hàng NAPAS và cửa hàng. Việc này chỉ đọc dữ liệu, không sửa gì.',
  TRACE_MONEY_TRAIL: 'Hệ thống lần theo dòng tiền qua các ví nhận. Việc này chỉ đọc dữ liệu, không sửa gì.',
  AUDIT_ESTATE_CLAIM: 'Hệ thống kiểm kê tài sản và các khoản nghĩa vụ của người đã mất. Việc này chỉ đọc dữ liệu, không sửa gì.',
};

/**
 * One sentence on what a card is, for the detail panel: what the job does, who does it, and what it changes. Written for a
 * person who has never heard of the job.
 */
export function describeNodeMeaning(node: TraceNode): string {
  switch (node.kind) {
    case 'TASK': {
      switch (node.meta.taskType) {
        case 'COPILOT_SYNTHESIS':
          return 'AI đọc kết quả tra cứu (đã che thông tin cá nhân) rồi soạn tóm tắt và gợi ý để nhân viên dễ quyết định.';
        case 'VISION_FORENSICS':
          return 'AI đọc ảnh bằng OCR. Kết quả chỉ là gợi ý: nhân viên phải kiểm tra và xác nhận thì dữ liệu mới được dùng.';
        case 'FINQL_QUERY': {
          if (node.meta.side === true) return 'Một câu hỏi thêm của nhân viên. Việc này chỉ đọc dữ liệu và không nằm trong luồng chính của ticket.';
          const verb = node.meta.finqlVerb;
          return verb ? FINQL_MEANING[verb] : 'Hệ thống tra cứu dữ liệu. Việc này chỉ đọc dữ liệu, không sửa gì.';
        }
        default:
          return 'Một việc hệ thống tự làm cho ticket này.';
      }
    }
    case 'SAGA_STEP':
      if (node.meta.stepIndexes !== undefined) {
        return node.status === 'SKIPPED'
          ? 'Các bước này không chạy vì một bước trước đã dừng.'
          : 'Các bước này chưa đến lượt: hệ thống chỉ làm bước sau khi bước trước đã xong.';
      }
      return `Bước ${node.meta.stepIndex} của quy trình: ${lowerFirst(sagaStepLabel(node.meta.actionName))}.`;
    case 'ROLLBACK':
      return `Hệ thống hoàn lại bước ${node.meta.stepIndex} để đưa mọi thứ về như ban đầu: ${lowerFirst(compensationLabel(node.meta.compensateAction))}.`;
    case 'HUMAN_DECISION':
      if (node.meta.ocrConfirm === true) {
        return node.meta.pendingDecision === true
          ? 'Nhân viên cần kiểm tra các ô OCR rồi xác nhận. Chưa xác nhận thì dữ liệu chưa được dùng để tra cứu tiếp.'
          : 'Nhân viên đã kiểm tra các ô OCR và xác nhận. Chỉ sau bước này dữ liệu mới được dùng để tra cứu tiếp.';
      }
      if (node.meta.pendingDecision === true) return 'Hệ thống đã kiểm tra xong. Cần một nhân viên ký duyệt hoặc từ chối thì ticket mới đi tiếp.';
      return node.meta.decision ? DECISION_EFFECTS[node.meta.decision] : 'Quyết định của nhân viên.';
    case 'WAIT_CUSTOMER':
      return 'Khách mở liên kết, nhập số điện thoại mới, mã OTP và xác thực khuôn mặt. Liên kết có hiệu lực 30 phút; quá hạn thì các bước đã làm được hoàn lại.';
    case 'CHILD_RUN':
      return 'Ticket này đã chuyển cấp sang một ticket khác để xử lý tiếp. Bấm "Mở ticket này" để xem dấu vết của ticket đó.';
    case 'PARENT_RUN':
      return 'Ticket này được chuyển cấp từ ticket gốc. Bấm "Mở ticket này" để quay lại dấu vết của ticket gốc.';
  }
}

/** Counts for the line above the diagram. */
export interface TraceCounts {
  total: number;
  done: number;
  failed: number;
  open: number;
}

export function countTrace(model: TraceModel): TraceCounts {
  const own = model.nodes.filter((n) => n.kind !== 'CHILD_RUN' && n.kind !== 'PARENT_RUN');
  return {
    total: own.length,
    done: own.filter((n) => n.status === 'DONE').length,
    failed: own.filter((n) => n.status === 'FAILED').length,
    open: own.filter((n) => n.status === 'RUNNING' || n.status === 'WAITING').length,
  };
}
