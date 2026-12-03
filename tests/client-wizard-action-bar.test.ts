import { describe, expect, it } from 'vitest';
// Pure client modules, imported by relative path (the server/test tsconfig has no `@client/*` path), so the
// server/test import restriction is lifted for these two imports.
// eslint-disable-next-line no-restricted-imports
import {
  DEFAULT_FINISH_LABEL,
  DEFAULT_NEXT_LABEL,
  REASON_LOADING,
  REASON_NO_RUN,
  isBlockerReason,
  resolveActionBar,
} from '../src/client/components/wizard/action-bar-state';
// eslint-disable-next-line no-restricted-imports
import { resolveWizardAction } from '../src/client/components/wizard/wizard-registry';

const noop = () => undefined;

describe('wizard action bar model', () => {
  it('defaults to "Tiếp tục" on a loaded run before the last step', () => {
    const bar = resolveActionBar({ action: null, stepIndex: 1, stepCount: 4, runState: 'ready' });
    expect(bar).toMatchObject({ kind: 'next', label: DEFAULT_NEXT_LABEL, disabled: false, backDisabled: false });
  });

  it('defaults to "Hoàn tất & Về Trang chủ" on the last step', () => {
    const bar = resolveActionBar({ action: null, stepIndex: 2, stepCount: 3, runState: 'ready' });
    expect(bar).toMatchObject({ kind: 'finish', label: DEFAULT_FINISH_LABEL, disabled: false });
  });

  it('blocks the default action while loading or without a run, with a reason', () => {
    expect(resolveActionBar({ action: null, stepIndex: 0, stepCount: 4, runState: 'loading' })).toMatchObject({
      disabled: true,
      reason: REASON_LOADING,
    });
    expect(resolveActionBar({ action: null, stepIndex: 0, stepCount: 4, runState: 'none' })).toMatchObject({
      disabled: true,
      reason: REASON_NO_RUN,
    });
  });

  it('uses the registered action, keeps the 2:8 grid when Back is hidden and shows the reason only when disabled', () => {
    const blocked = resolveWizardAction({
      label: 'Ký duyệt & Chạy Saga',
      onClick: noop,
      disabled: true,
      disabledReason: 'ERR_POLICY_BLOCKED: Hard Blocker',
      tone: 'danger',
      hideBack: true,
    });
    const bar = resolveActionBar({ action: blocked, stepIndex: 1, stepCount: 4, runState: 'ready' });
    expect(bar).toMatchObject({
      kind: 'custom',
      label: 'Ký duyệt & Chạy Saga',
      tone: 'danger',
      disabled: true,
      reasonIsBlocker: true,
      backDisabled: true,
    });

    const enabled = resolveWizardAction({ label: 'Tiếp tục', onClick: noop, disabledReason: 'bỏ qua' });
    expect(resolveActionBar({ action: enabled, stepIndex: 0, stepCount: 4, runState: 'ready' }).reason).toBeUndefined();
  });

  it('treats only machine error codes as blocker reasons', () => {
    expect(isBlockerReason('ERR_LEGAL_NOTICE_UNDER_15D')).toBe(true);
    expect(isBlockerReason('Cần xác nhận OCR trước')).toBe(false);
    expect(isBlockerReason(undefined)).toBe(false);
  });
});
