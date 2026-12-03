import { describe, expect, it, vi } from 'vitest';
// Client unit tests test pure client modules on purpose (same approach as tests/client-navigation.test.ts):
// relative import because the server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import {
  ActionRegistry,
  GuardRegistry,
  isWizardActionBlocked,
  makeStepKey,
  resolveWizardAction,
} from '../src/client/components/wizard/wizard-registry';

const noop = (): void => undefined;

describe('GuardRegistry (exit guard = OR of all flags)', () => {
  it('is clean with no registrants', () => {
    expect(new GuardRegistry().isDirty()).toBe(false);
  });

  it('is dirty while any flag is set and clean once all are cleared', () => {
    const g = new GuardRegistry();
    g.set('ocr', true, 'OCR chưa xác nhận');
    g.set('decision', true);
    expect(g.isDirty()).toBe(true);
    g.set('ocr', false);
    expect(g.isDirty()).toBe(true);
    g.set('decision', false);
    expect(g.isDirty()).toBe(false);
  });

  it('unregisters a flag on unmount (remove) without touching the others', () => {
    const g = new GuardRegistry();
    g.set('a', true);
    g.set('b', true);
    g.remove('a');
    expect(g.isDirty()).toBe(true);
    g.remove('b');
    expect(g.isDirty()).toBe(false);
  });

  it('collects distinct non-empty reasons in registration order', () => {
    const g = new GuardRegistry();
    g.set('a', true, 'Saga đang chạy');
    g.set('b', true);
    g.set('c', true, 'Saga đang chạy');
    g.set('d', true, 'OCR chưa xác nhận');
    expect(g.reasons()).toEqual(['Saga đang chạy', 'OCR chưa xác nhận']);
  });

  it('notifies subscribers only on real changes', () => {
    const g = new GuardRegistry();
    const listener = vi.fn();
    const off = g.subscribe(listener);
    g.set('a', true, 'x');
    g.set('a', true, 'x');
    g.set('b', false);
    g.remove('missing');
    expect(listener).toHaveBeenCalledTimes(1);
    g.remove('a');
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    g.set('a', true);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('ActionRegistry (latest registration of the current step wins)', () => {
  it('applies defaults when resolving a config', () => {
    const a = resolveWizardAction({ label: 'Tiếp tục', onClick: noop, disabledReason: 'ignored while enabled' });
    expect(a).toMatchObject({
      label: 'Tiếp tục',
      disabled: false,
      disabledReason: undefined,
      loading: false,
      tone: 'primary',
      canGoBack: true,
      hideBack: false,
    });
    expect(isWizardActionBlocked(a)).toBe(false);
    expect(isWizardActionBlocked(resolveWizardAction({ label: 'x', onClick: noop, loading: true }))).toBe(true);
    const blocked = resolveWizardAction({ label: 'x', onClick: noop, disabled: true, disabledReason: 'Thiếu quyền' });
    expect(blocked.disabledReason).toBe('Thiếu quyền');
    expect(isWizardActionBlocked(blocked)).toBe(true);
  });

  it('returns null when the step registered nothing', () => {
    expect(new ActionRegistry().active('s1')).toBeNull();
  });

  it('latest registration wins and the earlier one returns after the later unregisters', () => {
    const r = new ActionRegistry();
    r.set('panel-a', 's1', { label: 'A', onClick: noop });
    r.set('panel-b', 's1', { label: 'B', onClick: noop });
    expect(r.active('s1')?.label).toBe('B');
    r.remove('panel-b');
    expect(r.active('s1')?.label).toBe('A');
    r.remove('panel-a');
    expect(r.active('s1')).toBeNull();
  });

  it('updating an existing registration keeps its position (does not steal the bar)', () => {
    const r = new ActionRegistry();
    r.set('a', 's1', { label: 'A', onClick: noop });
    r.set('b', 's1', { label: 'B', onClick: noop });
    r.set('a', 's1', { label: 'A2', onClick: noop, loading: true });
    expect(r.active('s1')?.label).toBe('B');
  });

  it('ignores registrations of another step (reset when the step changes)', () => {
    const r = new ActionRegistry();
    r.set('step1-body', makeStepKey('PLAYBOOK_1_CONSOLIDATION', 'run-1', 0), { label: 'Bước 1', onClick: noop });
    expect(r.active(makeStepKey('PLAYBOOK_1_CONSOLIDATION', 'run-1', 1))).toBeNull();
    r.set('step2-body', makeStepKey('PLAYBOOK_1_CONSOLIDATION', 'run-1', 1), { label: 'Bước 2', onClick: noop });
    expect(r.active(makeStepKey('PLAYBOOK_1_CONSOLIDATION', 'run-1', 1))?.label).toBe('Bước 2');
    expect(r.active(makeStepKey('PLAYBOOK_1_CONSOLIDATION', 'run-1', 0))?.label).toBe('Bước 1');
  });

  it('a component reused across steps moves its registration to the new step', () => {
    const r = new ActionRegistry();
    r.set('same', 's1', { label: 'X', onClick: noop });
    r.set('same', 's2', { label: 'X', onClick: noop });
    expect(r.active('s1')).toBeNull();
    expect(r.active('s2')?.label).toBe('X');
  });

  it('notifies subscribers only when the registration really changes', () => {
    const r = new ActionRegistry();
    const listener = vi.fn();
    r.subscribe(listener);
    r.set('a', 's1', { label: 'A', onClick: noop });
    r.set('a', 's1', { label: 'A', onClick: noop });
    expect(listener).toHaveBeenCalledTimes(1);
    r.set('a', 's1', { label: 'A', onClick: noop, tone: 'danger' });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(r.getVersion()).toBe(2);
  });

  it('builds distinct step keys per playbook, run and step', () => {
    const keys = new Set([
      makeStepKey('PLAYBOOK_1_CONSOLIDATION', 'r1', 0),
      makeStepKey('PLAYBOOK_1_CONSOLIDATION', 'r1', 1),
      makeStepKey('PLAYBOOK_1_CONSOLIDATION', 'r2', 0),
      makeStepKey('PLAYBOOK_3_SCAM_FREEZE', 'r1', 0),
      makeStepKey(null, null, 0),
    ]);
    expect(keys.size).toBe(5);
  });
});
