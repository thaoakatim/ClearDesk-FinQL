/**
 * "Offer the Customer Handoff modal once when the user arrives at Saga step 3 after approving".
 *
 * Step 2 marks the run when the approve response carried `demoHandoffToken`; step 3 consumes the mark the
 * first time a pending handoff with a token is on screen. A module-level set survives the step
 * components unmounting between the two steps, and a run is offered at most once.
 */
const pendingOffers = new Set<string>();

export function markHandoffOffer(runId: string): void {
  pendingOffers.add(runId);
}

export function hasHandoffOffer(runId: string): boolean {
  return pendingOffers.has(runId);
}

/** Returns true exactly once per mark. */
export function consumeHandoffOffer(runId: string): boolean {
  return pendingOffers.delete(runId);
}
