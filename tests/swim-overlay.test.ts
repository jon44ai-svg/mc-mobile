import { describe, expect, test } from 'vitest';

import { SWIM } from '../src/config/swim';
import { airBubbleGlyphs, SwimOverlay, type OverlayElementLike } from '../src/presentation/swim-overlay';

class FakeElement implements OverlayElementLike {
  style = { cssText: '' };
  textContent = '';
  removed = false;
  remove(): void {
    this.removed = true;
  }
}

function mounted(): { overlay: SwimOverlay; children: FakeElement[] } {
  const children: FakeElement[] = [];
  const overlay = new SwimOverlay(
    {
      appendChild: (child) => {
        if (child instanceof FakeElement) children.push(child);
        return child;
      },
    },
    { createElement: () => new FakeElement() },
  );
  return { overlay, children };
}

describe('swim overlay', () => {
  test('tint alpha tracks the underwater factor', () => {
    const { overlay, children } = mounted();
    const tint = children[0];
    expect(tint).toBeDefined();
    overlay.update(0, 1);
    expect(tint?.style.cssText).toContain('rgba(' + SWIM.underwaterTintRgb + ', 0.000)');
    overlay.update(1, 0.5);
    expect(tint?.style.cssText).toContain(SWIM.underwaterTintMaxAlpha.toFixed(3));
    expect(tint?.style.cssText).toContain('pointer-events:none');
  });

  test('bubbles show only while air is below full; null air hides them', () => {
    const { overlay, children } = mounted();
    const bubbles = children[1];
    overlay.update(1, 0.5);
    expect(bubbles?.style.cssText).toContain('display:block');
    expect(bubbles?.textContent).toBe(airBubbleGlyphs(0.5));
    overlay.update(0, 1);
    expect(bubbles?.style.cssText).toContain('display:none');
    overlay.update(1, null);
    expect(bubbles?.style.cssText).toContain('display:none');
  });

  test('glyph count matches the configured bubble count', () => {
    expect([...airBubbleGlyphs(1)]).toHaveLength(SWIM.airBubbleCount);
    expect(airBubbleGlyphs(0)).toBe('○'.repeat(SWIM.airBubbleCount));
    expect(airBubbleGlyphs(0.01)).toContain('●');
  });

  test('dispose removes both elements', () => {
    const { overlay, children } = mounted();
    overlay.dispose();
    expect(children.every((child) => child.removed)).toBe(true);
  });
});
