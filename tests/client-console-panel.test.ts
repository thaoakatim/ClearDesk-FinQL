import { describe, expect, it } from 'vitest';
import { bannedTermsIn } from './helpers/banned-terms';
// Client unit tests load pure client modules on purpose (same approach as tests/client-assistant-profile.test.ts):
// relative imports because the server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import {
  describeConsolePanel,
  shouldExplain,
  type ConsoleOutcomeInput,
  type ExplainState,
} from '../src/client/components/copilot/console-result';
// eslint-disable-next-line no-restricted-imports
import { CONSOLE_COPY } from '../src/client/lib/copy/finql-console';

const RAN: ConsoleOutcomeInput = { ok: true, taskId: 'TSK-ABC12345', status: 'SUCCEEDED' };
const QUEUED: ConsoleOutcomeInput = { ok: true, taskId: 'TSK-ABC12345', status: 'QUEUED' };
const REFUSED: ConsoleOutcomeInput = { ok: false, code: 'ERR_FINQL_MUTATION_FORBIDDEN', message: 'FinQL bị từ chối.' };
const IDLE: ExplainState = { phase: 'idle' };

describe('shouldExplain: only a command that ran to the end has a result to explain', () => {
  it('is true for a succeeded task with an id', () => {
    expect(shouldExplain(RAN)).toBe(true);
  });

  it.each<[string, ConsoleOutcomeInput | null]>([
    ['nothing ran yet', null],
    ['a refused command', REFUSED],
    ['a task still queued', QUEUED],
    ['a task without an id', { ok: true, taskId: null, status: 'SUCCEEDED' }],
    ['a task without a status', { ok: true, taskId: 'TSK-ABC12345', status: null }],
  ])('is false for %s', (_name, outcome) => {
    expect(shouldExplain(outcome)).toBe(false);
  });
});

describe('describeConsolePanel: what the result area shows', () => {
  it('idle before the first command', () => {
    expect(describeConsolePanel({ running: false, outcome: null, explain: IDLE })).toMatchObject({
      stage: 'idle',
      status: null,
      explanation: null,
      canRetryExplain: false,
      canOpenTrace: false,
    });
  });

  it('running wins over an older outcome', () => {
    const view = describeConsolePanel({ running: true, outcome: RAN, explain: { phase: 'done', answer: 'cũ', aiMode: 'bedrock' } });
    expect(view.stage).toBe('running');
    expect(view.explanation).toBeNull();
  });

  it('a refused command shows its plain explanation, never asks for an explanation and has no trace button', () => {
    const view = describeConsolePanel({ running: false, outcome: REFUSED, explain: { phase: 'explaining' } });
    expect(view.stage).toBe('refused');
    expect(view.status?.tone).toBe('danger');
    expect(view.status?.reference).toBe('ERR_FINQL_MUTATION_FORBIDDEN');
    expect(view.explanation).toBeNull();
    expect(view.canOpenTrace).toBe(false);
    expect(view.canRetryExplain).toBe(false);
  });

  it('a command that ran shows the status first, then waits for Nova Lite', () => {
    const view = describeConsolePanel({ running: false, outcome: RAN, explain: { phase: 'explaining' } });
    expect(view).toMatchObject({ stage: 'explaining', explanation: null, canOpenTrace: true, canRetryExplain: false });
    expect(view.status).toMatchObject({ tone: 'success', title: 'Lệnh đã chạy xong', reference: 'TSK-ABC12345' });
  });

  it('the first moment after the command, before the explanation was asked, also reads as waiting', () => {
    expect(describeConsolePanel({ running: false, outcome: RAN, explain: IDLE }).stage).toBe('explaining');
  });

  it('carries the text and who wrote it once the explanation is back', () => {
    const view = describeConsolePanel({
      running: false,
      outcome: RAN,
      explain: { phase: 'done', answer: 'Khách có 2 ví.', aiMode: 'bedrock' },
    });
    expect(view).toMatchObject({
      stage: 'explained',
      explanation: { answer: 'Khách có 2 ví.', aiMode: 'bedrock' },
      canOpenTrace: true,
      canRetryExplain: false,
      problem: null,
    });
  });

  it('a failed explanation says what went wrong in plain words, keeps the status and offers a retry', () => {
    const view = describeConsolePanel({
      running: false,
      outcome: RAN,
      explain: { phase: 'failed', code: 'ERR_TASK_NOT_FOUND', message: 'x' },
    });
    expect(view.stage).toBe('explain-failed');
    expect(view.status?.tone).toBe('success');
    expect(view.canRetryExplain).toBe(true);
    expect(view.canOpenTrace).toBe(true);
    expect(view.problem).toEqual({
      title: 'Không tìm thấy kết quả tra cứu cần giải thích trong ticket này.',
      nextStep: 'Chạy lại lệnh FinQL rồi bấm giải thích.',
      reference: 'ERR_TASK_NOT_FOUND',
    });
  });

  it('a failure the explainer does not know keeps the server sentence', () => {
    const view = describeConsolePanel({
      running: false,
      outcome: RAN,
      explain: { phase: 'failed', code: 'NETWORK_ERROR', message: 'Không gửi được yêu cầu tới máy chủ.' },
    });
    expect(view.problem?.title).toBe('Không gửi được yêu cầu tới máy chủ.');
  });

  it('a task that is not finished shows the status only, with the trace button', () => {
    const view = describeConsolePanel({ running: false, outcome: QUEUED, explain: IDLE });
    expect(view).toMatchObject({ stage: 'ran', explanation: null, canOpenTrace: true, canRetryExplain: false });
  });

  it('every sentence of the result area is plain Vietnamese: no banned technical word', () => {
    const sentences = [
      ...Object.values(CONSOLE_COPY),
      ...[RAN, QUEUED, REFUSED].flatMap((outcome) => {
        const view = describeConsolePanel({ running: false, outcome, explain: IDLE });
        return [view.status?.title, view.status?.detail, view.status?.nextStep].filter((s): s is string => Boolean(s));
      }),
    ];
    for (const sentence of sentences) expect(bannedTermsIn(sentence), sentence).toEqual([]);
  });
});
