import { useMemo } from 'react';
import { BookOpen, Route } from 'lucide-react';
import { describeTrace, TRACE_READING_GUIDE, TRACE_READING_TITLE, TRACE_STORY_TITLE } from './trace-narrative';
import type { TraceModel } from './trace-types';

/**
 * The written description that goes with every trace diagram, in plain words for staff: how to read the picture
 * ("Cách đọc sơ đồ này") on the left and the story of this ticket ("Diễn biến của ticket này") on the right from
 * `desk` up (stacked on narrow screens). Each column scrolls independently so the viewport stays un-scrolled.
 */
export function TraceNarrative({ model }: { model: TraceModel }) {
  const story = useMemo(() => describeTrace(model), [model]);
  return (
    <div aria-label="Cách đọc và diễn biến sơ đồ" className="grid grid-cols-1 gap-3 desk:min-h-0 desk:flex-1 desk:grid-cols-2 desk:gap-4">
      <section aria-label={TRACE_READING_TITLE} className="flex flex-col gap-2 rounded-card border border-line bg-subtle p-3.5 desk:min-h-0">
        <h3 className="type-card-label flex shrink-0 items-center gap-1.5 text-ink">
          <BookOpen aria-hidden="true" className="size-4 text-momo-pink-plus2" />
          {TRACE_READING_TITLE}
        </h3>
        <ul className="type-caption list-disc space-y-1.5 pl-5 text-ink-secondary desk:min-h-0 desk:flex-1 desk:overflow-y-auto desk:pr-1">
          {TRACE_READING_GUIDE.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      <section aria-label={TRACE_STORY_TITLE} className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3.5 shadow-card desk:min-h-0">
        <h3 className="type-card-label flex shrink-0 items-center gap-1.5 text-ink">
          <Route aria-hidden="true" className="size-4 text-momo-pink-plus2" />
          {TRACE_STORY_TITLE}
        </h3>
        {story.length === 0 ? (
          <p className="type-caption text-ink-muted">Chưa có diễn biến nào được ghi nhận cho ticket này.</p>
        ) : (
          <ol className="space-y-2 text-[13px] leading-[1.45] text-ink-secondary desk:min-h-0 desk:flex-1 desk:overflow-y-auto desk:pr-1">
            {story.map((paragraph, i) => (
              <li key={`${i}:${paragraph}`} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-1">
                <span aria-hidden="true" className="text-right text-[11px] font-semibold leading-[1.45rem] text-ink-disabled tabular-nums">
                  {i + 1}.
                </span>
                <p>{paragraph}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
