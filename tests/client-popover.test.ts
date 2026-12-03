import { describe, expect, it } from 'vitest';
// Client unit tests (design.md: `tests/client-*.test.ts`) test pure client modules on purpose, so the
// server/test import restriction is lifted for this import. Relative path because the server/test tsconfig
// has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import { placePopover } from '../src/client/components/ui/popover-position';

const VIEWPORT = { width: 1366, height: 650 };
/** The bell: 40px square near the top right corner of a 1366px wide page. */
const BELL = { top: 12, right: 1334, bottom: 52, left: 1294 };

describe('placePopover', () => {
  it('hangs the panel under the anchor, right edges aligned, with the default 8px gap', () => {
    expect(placePopover(BELL, VIEWPORT, { width: 420, align: 'end' })).toEqual({
      top: 60,
      left: 914,
      width: 420,
      maxHeight: 582,
    });
  });

  it('lines the left edges up for align start', () => {
    const spot = placePopover({ top: 100, right: 340, bottom: 140, left: 300 }, VIEWPORT, { width: 420, align: 'start' });
    expect(spot.left).toBe(300);
    expect(spot.top).toBe(148);
  });

  it('keeps the panel inside the viewport horizontally', () => {
    const nearLeftEdge = placePopover({ top: 0, right: 60, bottom: 40, left: 20 }, VIEWPORT, { width: 420, align: 'end' });
    expect(nearLeftEdge.left).toBe(8);

    const nearRightEdge = placePopover({ top: 0, right: 1360, bottom: 40, left: 1320 }, VIEWPORT, { width: 420, align: 'start' });
    expect(nearRightEdge.left + nearRightEdge.width).toBe(VIEWPORT.width - 8);
  });

  it('shrinks the panel on a viewport narrower than the wanted width', () => {
    const phoneBell = { top: 12, right: 344, bottom: 52, left: 304 };
    const spot = placePopover(phoneBell, { width: 360, height: 640 }, { width: 420, align: 'end' });
    expect(spot.width).toBe(344);
    expect(spot.left).toBe(8);
  });

  it('limits the height to the space under the anchor but never below the minimum', () => {
    const shortViewport = placePopover(BELL, { width: 1366, height: 400 }, { width: 420, align: 'end' });
    expect(shortViewport.maxHeight).toBe(332);

    const lowAnchor = { top: 360, right: 400, bottom: 400, left: 360 };
    const tinyViewport = { width: 1366, height: 420 };
    expect(placePopover(lowAnchor, tinyViewport, { width: 420, align: 'end' }).maxHeight).toBe(160);
    expect(placePopover(lowAnchor, tinyViewport, { width: 420, align: 'end', minHeight: 200 }).maxHeight).toBe(200);
  });

  it('honours a custom gap and margin', () => {
    const spot = placePopover(BELL, VIEWPORT, { width: 420, align: 'end', gap: 4, margin: 16 });
    expect(spot.top).toBe(56);
    expect(spot.maxHeight).toBe(650 - 56 - 16);
  });
});
