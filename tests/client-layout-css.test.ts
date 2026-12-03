import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Guards the CSS the workflow frame is built on (plan 05, sections 0.1 and 1): the `desk` variant, the two bar heights
 * and the `desk-fit` utility. Components only carry class names, so a drift here would break every screen at once
 * and no other unit test would notice.
 */
const css = readFileSync(fileURLToPath(new URL('../src/client/styles/index.css', import.meta.url)), 'utf8');

/** Media condition of `@custom-variant desk (@media ...)`. */
function deskVariantCondition(): string | null {
  return /@custom-variant desk \(@media ([^;]+)\);/.exec(css)?.[1] ?? null;
}

/** Media condition written inside `@utility desk-fit { @media ... { ... } }`. */
function deskFitCondition(): string | null {
  return /@utility desk-fit \{\s*@media ([^{]+?)\s*\{/.exec(css)?.[1] ?? null;
}

describe('workflow frame CSS', () => {
  it('defines the desk variant as >= 1024px wide and >= 560px tall', () => {
    expect(deskVariantCondition()).toBe('(min-width: 1024px) and (min-height: 560px)');
  });

  it('sizes the bars the body fits between: 61px on top (5px progress + 56px sub-header) and 76px action bar', () => {
    expect(css).toMatch(/--wizard-top:\s*61px;/);
    expect(css).toMatch(/--wizard-bottom:\s*76px;/);
  });

  it('defines desk-fit as the space between the bars, clipped, under the same condition as the desk variant', () => {
    expect(deskFitCondition()).not.toBeNull();
    // The utility cannot use the variant, so it repeats the condition: both must change together.
    expect(deskFitCondition()).toBe(deskVariantCondition());
    const block = /@utility desk-fit \{[\s\S]*?\n\}/.exec(css)?.[0] ?? '';
    expect(block).toContain('height: calc(100dvh - var(--wizard-top) - var(--wizard-bottom));');
    expect(block).toContain('overflow: hidden;');
  });
});
