import type { Task, VisionResult, VisionStatus } from '@shared/types';
import { readVisionPayload } from './vision-payload';

/**
 * Task status → OCR status. RUNNING (analysis in flight, or interrupted by a restart) and
 * DEAD_LETTERED (analysis failed) carry no reading to show, so they are not listed; the task itself
 * still appears in the run's `tasks`.
 */
function visionStatusOf(task: Task): VisionStatus | null {
  if (task.status === 'SUCCEEDED') return 'CONFIRMED';
  if (task.status === 'WAITING_HUMAN') return 'PENDING_CONFIRMATION';
  return null;
}

/** One OCR attempt as the API shows it, or null when the task is not a listable OCR result. Not masked. */
export function toVisionResult(task: Task): VisionResult | null {
  if (task.task_type !== 'VISION_FORENSICS') return null;
  const status = visionStatusOf(task);
  if (!status) return null;
  const payload = readVisionPayload(task.result_payload, task.task_id);
  if (!payload) return null;
  if (status === 'CONFIRMED' && payload.confirmedFields === null) return null;
  return {
    runId: task.run_id,
    taskId: task.task_id,
    target: payload.target,
    sampleId: payload.sampleId,
    ocrMode: payload.ocrMode,
    requiresManualEntry: payload.requiresManualEntry,
    status,
    aiMode: payload.aiMode,
    fields: payload.fields,
    confirmedFields: payload.confirmedFields,
    visualAnomalyScore: payload.visualAnomalyScore,
    notes: payload.notes,
    sampleCheck: payload.sampleCheck,
    followUpTaskId: payload.followUpTaskId,
    amountMismatch: payload.amountMismatch,
    imageSha256: payload.image.sha256,
    imageBytes: payload.image.bytes,
    createdAt: task.created_at,
    confirmedAt: payload.confirmedAt,
    confirmedBy: payload.confirmedBy,
  };
}

/**
 * O2–O6: OCR results of a run (VISION_FORENSICS tasks), oldest first, read from stored task payloads.
 * Payloads without a `target` (not written by the OCR routes) are skipped. The caller masks the list
 * for the viewer role.
 */
export function listVisionResults(tasks: readonly Task[]): VisionResult[] {
  return [...tasks]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .flatMap((task) => {
      const result = toVisionResult(task);
      return result ? [result] : [];
    });
}
