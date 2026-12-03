import { useMemo } from 'react';
import { BookOpen, Route } from 'lucide-react';
import { Card } from '@client/components/ui';
import { describeTrace, TRACE_READING_GUIDE, TRACE_READING_TITLE, TRACE_STORY_TITLE } from './trace-narrative';
import type { TraceModel } from './trace-types';

/**
 * The written description that goes with every trace diagram, in plain words for staff: how to read the picture
 * ("Cách đọc sơ đồ này") and the story of this ticket from its start to where it stands now, with the times, the
 * waits and, when something failed, why and what to do. No code is written in the sentences; codes are in the detail
 * of a card.
 */
export function TraceNarrative({ model }: { model: TraceModel }) {
  const story = useMemo(() => describeTrace(model), [model]);
  return (
    <Card as="section" aria-label="Bản mô tả sơ đồ" padding="sm" className="space-y-3">
      <div className="space-y-1.5 rounded-xl border border-line bg-subtle px-3 py-2.5">
        <h3 className="type-card-label flex items-center gap-1.5 text-ink">
          <BookOpen aria-hidden="true" className="size-4 text-momo-pink-plus2" />
          {TRACE_READING_TITLE}
        </h3>
        <ul className="type-caption list-disc space-y-0.5 pl-5 text-ink-secondary">
          {TRACE_READING_GUIDE.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>

      <div className="space-y-1.5">
        <h3 className="type-card-label flex items-center gap-1.5 text-ink">
          <Route aria-hidden="true" className="size-4 text-momo-pink-plus2" />
          {TRACE_STORY_TITLE}
        </h3>
        <ol className="space-y-1.5 text-[13px] leading-[1.45] text-ink-secondary">
          {story.map((paragraph, i) => (
            <li key={`${i}:${paragraph}`} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-1">
              <span aria-hidden="true" className="text-right text-[11px] font-semibold leading-[1.45rem] text-ink-disabled tabular-nums">
                {i + 1}.
              </span>
              <p>{paragraph}</p>
            </li>
          ))}
        </ol>
      </div>
    </Card>
  );
}
