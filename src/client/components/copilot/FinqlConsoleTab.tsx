import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Lock, LockKeyhole, Play, ShieldX } from 'lucide-react';
import { useWorkspace, type FinqlConsoleOutcome } from '@client/context/workspace-context';
import { permissionLock } from '@client/lib/run-rules';
import { useNavigation } from '@client/navigation/navigation-context';
import { Button } from '@client/components/ui';
import { ConsoleExplanation } from './ConsoleExplanation';
import { describeConsolePanel, shouldExplain, type ExplainState } from './console-result';
import { DEFAULT_FINQL_QUERY, FINQL_QUICK_TESTS, type FinqlQuickTest, type FinqlQuickTestId } from './finql-quick-tests';

export interface FinqlConsoleTabProps {
  /** Loads one of the quick-test queries into the editor on mount (it is not run automatically). */
  initialQuickTest?: FinqlQuickTestId;
  /** Focuses the editor when the value changes (used by the hub to open the console ready to type). */
  focusToken?: string | number;
  /** Called before the full-screen Tasks & Audit log opens (the assistant drawer closes itself). */
  onOpenTrace?: () => void;
}

const QUICK_TEST_ICONS: Readonly<Record<FinqlQuickTestId, ReactNode>> = {
  delete: <ShieldX aria-hidden="true" className="size-4 text-danger-solid" />,
  nd13: <LockKeyhole aria-hidden="true" className="size-4 text-warning-text" />,
};

function QuickTestRow({
  test,
  disabled,
  title,
  onRun,
}: {
  test: FinqlQuickTest;
  disabled: boolean;
  title: string | undefined;
  onRun: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-line bg-subtle p-2">
      <Button variant="outline" size="md" disabled={disabled} title={title} leftIcon={QUICK_TEST_ICONS[test.id]} onClick={onRun}>
        {test.label}
      </Button>
      <p className="type-caption min-w-0 flex-1 basis-44 text-ink-secondary">{test.description}</p>
    </div>
  );
}

/**
 * FinQL Console: the area where a staff member types a FinQL command. The editor keeps its dark code look. Wide
 * (a container of 768px or more) the editor sits on the left and the two safety tests on the right, and the result runs
 * across the whole width underneath; narrower (the assistant drawer, a phone) the parts stack with the result last.
 * After a command runs, Nova Lite explains its result in the result area. FinQL only reads, and only inside the open ticket.
 */
export function FinqlConsoleTab({ initialQuickTest, focusToken, onOpenTrace }: FinqlConsoleTabProps = {}) {
  const { activeRunId, activeRunDetail, actorRole, executeFinqlConsole, explainFinqlConsole } = useWorkspace();
  const { openTraceScreen } = useNavigation();
  const latestCompiled = activeRunDetail?.tasks.find((t) => t.compiled_finql)?.compiled_finql ?? DEFAULT_FINQL_QUERY;

  const [query, setQuery] = useState(initialQuickTest ? FINQL_QUICK_TESTS[initialQuickTest].query : latestCompiled);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<FinqlConsoleOutcome | null>(null);
  const [explain, setExplain] = useState<ExplainState>({ phase: 'idle' });
  /** Counts the commands and explanations asked. An answer that comes back for an older number is dropped. */
  const turnRef = useRef(0);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const editorId = useId();
  const lock = permissionLock(actorRole, 'RUN_FINQL_CONSOLE');
  const blocked = running || lock !== null || !activeRunId;
  const panel = describeConsolePanel({ running, outcome, explain });

  useEffect(() => {
    if (focusToken !== undefined) editorRef.current?.focus();
  }, [focusToken]);

  // A new result or explanation may sit below the fold of a short pane or a phone: bring it into view.
  useEffect(() => {
    if (panel.stage === 'idle' || panel.stage === 'running') return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    resultRef.current?.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [panel.stage]);

  const explainTask = async (taskId: string, turn: number) => {
    setExplain({ phase: 'explaining' });
    const result = await explainFinqlConsole(taskId);
    if (turnRef.current !== turn) return;
    setExplain(
      result.ok
        ? { phase: 'done', answer: result.answer, aiMode: result.aiMode }
        : { phase: 'failed', code: result.code, message: result.message },
    );
  };

  const run = async (text: string) => {
    if (running || lock || !activeRunId) return;
    const turn = ++turnRef.current;
    setRunning(true);
    setOutcome(null);
    setExplain({ phase: 'idle' });
    try {
      const result = await executeFinqlConsole(text);
      if (turnRef.current !== turn) return;
      setOutcome(result);
      if (shouldExplain(result)) void explainTask(result.taskId, turn);
    } finally {
      setRunning(false);
    }
  };

  const retryExplain = () => {
    if (outcome && shouldExplain(outcome)) void explainTask(outcome.taskId, ++turnRef.current);
  };

  const openTrace = () => {
    onOpenTrace?.();
    openTraceScreen();
  };

  const runQuickTest = (id: FinqlQuickTestId) => {
    const test = FINQL_QUICK_TESTS[id];
    setQuery(test.query);
    void run(test.query);
  };

  const disabledTitle = lock ?? (!activeRunId ? 'Chọn một ticket trước khi chạy lệnh' : undefined);

  return (
    <div className="@container h-full text-[13px] text-ink">
      {/* Stacked (a narrow container): the parts keep their own height and the tab panel scrolls. From 768px of container width: the editor and the tests side by side, the result across the whole width below, each scrolling inside its own cell. */}
      <div className="flex flex-col gap-3 @3xl:grid @3xl:h-full @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @3xl:grid-rows-[minmax(0,5fr)_minmax(0,6fr)] @3xl:gap-4">
        <section aria-label="Soạn câu lệnh" className="flex flex-col gap-2.5 @3xl:min-h-0">
          <p className="text-ink-secondary">
            FinQL Console chỉ đọc dữ liệu và chỉ tra cứu trong phạm vi ticket đang xem. Gõ một câu lệnh FinQL vào khung bên
            dưới rồi bấm “Chạy lệnh”.
          </p>
          <label htmlFor={editorId} className="type-micro text-ink-muted">
            Câu lệnh FinQL (chỉ đọc)
          </label>
          <textarea
            id={editorId}
            ref={editorRef}
            rows={5}
            value={query}
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            className="min-h-[7.5rem] w-full resize-y rounded-xl border border-code-bg bg-code-bg p-3 font-mono text-[12px] leading-relaxed text-momo-pink-minus2 placeholder:text-ink-disabled focus-visible:border-momo-pink-plus2 @3xl:max-h-[18rem] @3xl:min-h-[3.5rem] @3xl:flex-1 @3xl:resize-none"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="md"
              loading={running}
              disabled={blocked}
              title={disabledTitle}
              leftIcon={lock ? <Lock className="size-4" /> : <Play className="size-4" />}
              onClick={() => void run(query)}
            >
              {running ? 'Đang chạy…' : 'Chạy lệnh'}
            </Button>
            {!activeRunId && <span className="text-xs text-ink-muted">Chọn một ticket để chạy lệnh trong phạm vi ticket đó.</span>}
          </div>
          {lock && (
            <div className="flex items-start gap-1.5 rounded-xl border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-text">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{lock}</span>
            </div>
          )}
        </section>

        <section aria-label="Bài thử" className="space-y-2 @3xl:min-h-0 @3xl:overflow-y-auto">
          <h3 className="type-micro text-ink-muted">Thử các lớp bảo vệ của hệ thống</h3>
          <QuickTestRow test={FINQL_QUICK_TESTS.delete} disabled={blocked} title={disabledTitle} onRun={() => runQuickTest('delete')} />
          <QuickTestRow test={FINQL_QUICK_TESTS.nd13} disabled={blocked} title={disabledTitle} onRun={() => runQuickTest('nd13')} />
        </section>

        <section aria-label="Kết quả" className="@3xl:col-span-2 @3xl:min-h-0 @3xl:overflow-y-auto">
          <div ref={resultRef} className="scroll-mb-2 space-y-2">
            <h3 className="type-micro text-ink-muted">Kết quả</h3>
            <ConsoleExplanation view={panel} onRetryExplain={retryExplain} onOpenTrace={openTrace} />
          </div>
        </section>
      </div>
    </div>
  );
}
