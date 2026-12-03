import type { AiMode, DecisionBrief, PlaybookType } from '@shared/types';

/**
 * What "Tóm tắt và gợi ý của AI" shows besides the summary. Pure (no React, no DOM): tests/client-policy-card.test.ts
 * loads this file through a relative path, so every import here is `@shared/*`.
 */

export interface BriefTextPart {
  title: string;
  text: string;
  /** Who wrote this part. Each part of a brief has its own mode: one may be the model's and another the fixed template. */
  aiMode: AiMode;
}

/** Title of the written explanation (PB3 only). */
export const EXPLANATION_TITLE = 'Giải thích';

/** A scam victim is reassured; the customer of any other ticket simply gets a message about the request. */
export function customerMessageTitle(playbook: PlaybookType): string {
  return playbook === 'PLAYBOOK_3_SCAM_FREEZE' ? 'Gợi ý lời trấn an khách' : 'Tin nhắn gợi ý gửi khách';
}

function usable(part: { text: string } | undefined): part is { text: string; aiMode: AiMode } {
  return part !== undefined && part.text.trim() !== '';
}

/** The explanation, when the brief has one with some text. */
export function explanationOf(brief: DecisionBrief): BriefTextPart | null {
  return usable(brief.explanation) ? { title: EXPLANATION_TITLE, text: brief.explanation.text, aiMode: brief.explanation.aiMode } : null;
}

/**
 * The message to suggest to the customer: the AI-written one (`reassurance`) when the brief has it, else the fixed
 * draft every playbook carries (`customerDraftMessage`, always a template, so its mode is `fallback`). null when
 * the brief has neither.
 */
export function customerMessageOf(brief: DecisionBrief, playbook: PlaybookType): BriefTextPart | null {
  const title = customerMessageTitle(playbook);
  if (usable(brief.reassurance)) return { title, text: brief.reassurance.text, aiMode: brief.reassurance.aiMode };
  const draft = brief.customerDraftMessage;
  return draft !== undefined && draft.trim() !== '' ? { title, text: draft, aiMode: 'fallback' } : null;
}
