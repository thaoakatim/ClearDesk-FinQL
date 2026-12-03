import type { Ticket } from '@shared/types';
import { Sparkles } from 'lucide-react';
import { AiModeBadge } from '@client/components/common/AiModeBadge';
import { CopyButton } from '@client/components/common/CopyButton';
import { LoadingLabel, SkeletonBlock } from '@client/components/common/Skeleton';
import { Card } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { customerMessageOf, explanationOf, type BriefTextPart } from './brief-parts';

/** Name of the card: what the AI wrote for the staff member about this ticket. */
export const BRIEF_CARD_TITLE = 'Tóm tắt và gợi ý của AI';

/** Shown, with a skeleton, while the brief is still being written (it is stored a moment after the ticket opens). */
export const BRIEF_PENDING_TEXT = 'AI đang soạn tóm tắt...';

interface BriefTextProps {
  part: BriefTextPart;
  compact: boolean;
  /** The message to the customer gets its own box so staff do not mix it up with what is for them. */
  tone?: 'plain' | 'customer';
}

/** One written part with its own "who wrote it" badge and a copy button. */
function BriefText({ part, compact, tone = 'plain' }: BriefTextProps) {
  return (
    <section
      className={cx('space-y-1 rounded-xl', tone === 'customer' && 'border border-line bg-subtle', tone === 'customer' && (compact ? 'p-2' : 'p-3'))}
      aria-label={part.title}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <h4 className="type-caption font-semibold text-ink-secondary">{part.title}</h4>
          <AiModeBadge mode={part.aiMode} />
        </div>
        <CopyButton text={part.text} label="Sao chép" className="px-2 py-0.5 text-[11px]" />
      </div>
      <p className="whitespace-pre-wrap break-words text-ink">{part.text}</p>
    </section>
  );
}

export interface DecisionBriefCardProps {
  ticket: Ticket;
  /** Narrow/summary boxes: only show summary (and optionally recommendation), omitting explanation and customer draft. */
  compact?: boolean;
  /** Hides the green recommendation callout when the screen displays policy.recommendedAction elsewhere. */
  hideRecommendation?: boolean;
  /** Optional custom heading override (e.g. "Tóm tắt" or "Tóm tắt ticket"). */
  title?: string;
  /** Optional short ticket description rendered above the AI summary when used on Step 1. */
  ticketDescription?: string | null;
}

/**
 * "Tóm tắt và gợi ý của AI" (`ticket.decision_brief_json`): written a moment after the ticket opens and refreshed by
 * the run update stream. Full mode shows summary, explanation, key points, recommendation and suggested customer message;
 * `compact` keeps only the concise summary so step side-panes fit cleanly on one screen without repetition.
 */
export function DecisionBriefCard({
  ticket,
  compact = false,
  hideRecommendation = false,
  title = BRIEF_CARD_TITLE,
  ticketDescription,
}: DecisionBriefCardProps) {
  const brief = ticket.decision_brief_json;
  const explanation = !compact && brief ? explanationOf(brief) : null;
  const customerMessage = !compact && brief ? customerMessageOf(brief, ticket.playbook_type) : null;

  return (
    <Card
      as="section"
      padding={compact ? 'sm' : 'md'}
      className={cx('type-body', compact ? 'space-y-2' : 'space-y-2.5')}
      aria-label={title}
    >
      <div className="type-card-label flex items-center gap-1.5 text-ink">
        <Sparkles className="h-4 w-4 text-momo-pink-plus1" aria-hidden="true" />
        {title}
      </div>

      {ticketDescription && (
        <p className="type-caption whitespace-pre-wrap break-words rounded-xl border border-line bg-subtle px-3 py-2 text-ink-secondary">
          {ticketDescription}
        </p>
      )}

      {!brief ? (
        <div className="space-y-2" aria-busy="true">
          <LoadingLabel text={BRIEF_PENDING_TEXT} />
          <div aria-hidden="true" className="space-y-1.5">
            <SkeletonBlock className="h-2.5 w-full" />
            <SkeletonBlock className="h-2.5 w-11/12" />
            <SkeletonBlock className="h-2.5 w-2/3" />
          </div>
        </div>
      ) : (
        <>
          <BriefText part={{ title: 'Tóm tắt', text: brief.summary, aiMode: brief.aiMode }} compact={compact} />
          {explanation && <BriefText part={explanation} compact={compact} />}

          {!compact && brief.keyFindings.length > 0 && (
            <ul className="type-caption list-disc space-y-0.5 pl-4 text-ink-secondary">
              {brief.keyFindings.map((finding, i) => (
                <li key={`${i}:${finding}`}>{finding}</li>
              ))}
            </ul>
          )}

          {!hideRecommendation && !compact && (
            <div className="type-caption rounded-xl border border-success-border bg-success-bg px-3 py-2 text-success-text">
              <span className="font-semibold">Khuyến nghị: </span>
              {brief.recommendedAction}
            </div>
          )}

          {customerMessage && <BriefText part={customerMessage} compact={compact} tone="customer" />}
        </>
      )}
    </Card>
  );
}
