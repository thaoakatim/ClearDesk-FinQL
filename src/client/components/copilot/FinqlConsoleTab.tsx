import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Lock, LockKeyhole, Play, ShieldAlert, ShieldX } from 'lucide-react';
import { useWorkspace, type FinqlConsoleOutcome } from '@client/context/workspace-context';
import { permissionLock } from '@client/lib/run-rules';
import { Button } from '@client/components/ui';
import { describeConsoleOutcome, type ConsoleResultView } from './console-result';
import { DEFAULT_FINQL_QUERY, FINQL_QUICK_TESTS, type FinqlQuickTest, type FinqlQuickTestId } from './finql-quick-tests';

export interface FinqlConsoleTabProps {
  /** Loads one of the quick-test queries into the editor on mount (it is not run automatically). */
  initialQuickTest?: FinqlQuickTestId;
  /** Focuses the editor when the value changes (used by the hub to open the console ready to type). */
  focusToken?: string | number;
}

const QUICK_TEST_ICONS: Readonly<Record<FinqlQuickTestId, ReactNode>> = {
  delete: <ShieldX aria-hidden="true" className="size-4 text-danger-solid" />,
  nd13: <LockKeyhole aria-hidden="true" className="size-4 text-warning-text" />,
};

/** The result of the last command, or a hint while there is none. A refusal is explained in plain words with its code in small type. */
function ResultBox({ view, running }: { view: ConsoleResultView | null; running: boolean }) {
  if (running) {
    return (
      <div role="status" className="rounded-xl border border-line bg-subtle p-3 text-xs text-ink-secondary">
        Đang chạy lệnh…
      </div>
    );
  }
  if (!view) {
    return (
      <div className="rounded-xl border border-dashed border-line-strong bg-subtle p-3 text-xs text-ink-muted">
        Kết quả của lệnh sẽ hiện ở đây. Bấm “Chạy lệnh” hoặc một nút thử ở trên.
      </div>
    );
  }
  const success = view.tone === 'success';
  return (
    <div
      role={success ? 'status' : 'alert'}
      className={
        success
          ? 'flex items-start gap-2 rounded-xl border border-success-border bg-success-bg p-3 text-success-text'
          : 'flex items-start gap-2 rounded-xl border border-danger-border bg-danger-bg p-3 text-danger-text'
      }
    >
      {success ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      ) : (
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      )}
      <div className="min-w-0 space-y-1 text-xs leading-relaxed">
        <div className="text-[13px] font-semibold">{view.title}</div>
        {view.detail && <div className="break-words">{view.detail}</div>}
        {view.nextStep && <div className="break-words">{view.nextStep}</div>}
        {view.reference && <code className="block break-all font-mono text-[11px] opacity-80">{view.reference}</code>}
      </div>
    </div>
  );
}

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
 * (a container of 768px or more) it is two columns, the editor on the left and the two safety tests with the result on the
 * right; narrower (the assistant drawer, a phone) the parts stack. FinQL only reads, and only inside the open ticket.
 */
export function FinqlConsoleTab({ initialQuickTest, focusToken }: FinqlConsoleTabProps = {}) {
  const { activeRunId, activeRunDetail, actorRole, executeFinqlConsole } = useWorkspace();
  const latestCompiled = activeRunDetail?.tasks.find((t) => t.compiled_finql)?.compiled_finql ?? DEFAULT_FINQL_QUERY;

  const [query, setQuery] = useState(initialQuickTest ? FINQL_QUICK_TESTS[initialQuickTest].query : latestCompiled);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<FinqlConsoleOutcome | null>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const editorId = useId();
  const lock = permissionLock(actorRole, 'RUN_FINQL_CONSOLE');
  const blocked = running || lock !== null || !activeRunId;

  useEffect(() => {
    if (focusToken !== undefined) editorRef.current?.focus();
  }, [focusToken]);

  // A new result may sit below the fold of a short pane or a phone: bring it into view.
  useEffect(() => {
    if (outcome === null) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    resultRef.current?.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [outcome]);

  const run = async (text: string) => {
    if (running || lock || !activeRunId) return;
    setRunning(true);
    try {
      setOutcome(await executeFinqlConsole(text));
    } finally {
      setRunning(false);
    }
  };

  const runQuickTest = (id: FinqlQuickTestId) => {
    const test = FINQL_QUICK_TESTS[id];
    setQuery(test.query);
    setOutcome(null);
    void run(test.query);
  };

  const disabledTitle = lock ?? (!activeRunId ? 'Chọn một ticket trước khi chạy lệnh' : undefined);
  const view = outcome ? describeConsoleOutcome(outcome) : null;

  return (
    <div className="@container h-full text-[13px] text-ink">
      {/* Stacked (a narrow container): the parts keep their own height and the tab panel scrolls. From 768px of container width: two columns as tall as the pane. */}
      <div className="flex flex-col gap-3 @3xl:grid @3xl:h-full @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @3xl:grid-rows-[minmax(0,1fr)] @3xl:gap-4">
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
            className="min-h-[7.5rem] w-full resize-y rounded-xl border border-code-bg bg-code-bg p-3 font-mono text-[12px] leading-relaxed text-momo-pink-minus2 placeholder:text-ink-disabled focus-visible:border-momo-pink-plus2 @3xl:max-h-[18rem] @3xl:flex-1 @3xl:resize-none"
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

        <section aria-label="Bài thử và kết quả" className="flex flex-col gap-3 @3xl:min-h-0 @3xl:overflow-y-auto">
          <div className="space-y-2">
            <h3 className="type-micro text-ink-muted">Thử các lớp bảo vệ của hệ thống</h3>
            <QuickTestRow test={FINQL_QUICK_TESTS.delete} disabled={blocked} title={disabledTitle} onRun={() => runQuickTest('delete')} />
            <QuickTestRow test={FINQL_QUICK_TESTS.nd13} disabled={blocked} title={disabledTitle} onRun={() => runQuickTest('nd13')} />
          </div>
          <div ref={resultRef} className="scroll-mb-2 space-y-2">
            <h3 className="type-micro text-ink-muted">Kết quả</h3>
            <ResultBox view={view} running={running} />
          </div>
        </section>
      </div>
    </div>
  );
}
