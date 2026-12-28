import { describe, expect, it } from 'vitest';
import {
  chooseAxisScale,
  estimateAxisWidth,
  formatAxisTick,
  formatLakh,
  formatOriginal,
  isUnit,
  makeMoney,
  toLakh,
} from '../domain/units';

describe('unit conversion', () => {
  it('converts rupees to lakhs', () => {
    expect(toLakh(1_840_000, 'rupees')).toBeCloseTo(18.4, 6);
  });

  it('leaves lakhs unchanged', () => {
    expect(toLakh(96.4, 'lakhs')).toBeCloseTo(96.4, 6);
  });

  it('converts crores to lakhs', () => {
    expect(toLakh(6.38, 'crores')).toBeCloseTo(638, 6);
  });

  it('round-trips without drift', () => {
    const original = 6.38;
    const lakh = toLakh(original, 'crores');
    expect(lakh / 100).toBeCloseTo(original, 10);
  });

  it('keeps the raw value and unit alongside the normalised one', () => {
    const money = makeMoney(6.38, 'crores');
    expect(money.raw).toBe(6.38);
    expect(money.rawUnit).toBe('crores');
    expect(money.lakh).toBeCloseTo(638, 6);
    expect(money.overridden).toBe(false);
  });

  it('refuses to normalise an unknown unit instead of assuming lakhs', () => {
    const money = makeMoney(100, 'thousands');
    expect(money.raw).toBe(100);
    expect(money.rawUnit).toBeNull();
    expect(money.rawUnitLabel).toBe('thousands');
    expect(money.lakh).toBeNull();
    expect(money.lakh).not.toBe(0);
  });

  it('refuses to coerce a numeric string', () => {
    const money = makeMoney('214.7', 'lakhs');
    expect(money.raw).toBeNull();
    expect(money.lakh).toBeNull();
  });

  it('applies an override without losing the filed value', () => {
    const money = makeMoney(8.91, 'lakhs', 'crores');
    expect(money.raw).toBe(8.91);
    expect(money.rawUnit).toBe('lakhs');
    expect(money.lakh).toBeCloseTo(891, 6);
    expect(money.overridden).toBe(true);
    expect(money.overrideUnit).toBe('crores');
  });

  it('recognises exactly the three known units', () => {
    expect(isUnit('rupees')).toBe(true);
    expect(isUnit('lakhs')).toBe(true);
    expect(isUnit('crores')).toBe(true);
    expect(isUnit('Lakhs')).toBe(false);
    expect(isUnit('thousands')).toBe(false);
    expect(isUnit(undefined)).toBe(false);
  });

  it('renders a missing figure as a dash, never as zero', () => {
    expect(formatLakh(null)).toBe('—');
    expect(formatLakh(0)).not.toBe('—');
  });

  it('shows the original figure with its own unit', () => {
    expect(formatOriginal(makeMoney(6.38, 'crores'))).toBe('6.38 crores');
    expect(formatOriginal(makeMoney(1_840_000, 'rupees'))).toBe('18,40,000 rupees');
  });
});

describe('chart axis scaling', () => {
  /**
   * The defect: a single formatter produced ticks like "1500000.0k" for a
   * company reporting in tens of thousands of crores. The labels were wider
   * than the fixed 52px gutter and were clipped at the chart's left edge.
   */
  it('keeps small figures in lakh', () => {
    const scale = chooseAxisScale([18.4, 96.4, 214.7, 638]);
    expect(scale.divisor).toBe(1);
    expect(scale.caption).toBe('lakh');
  });

  it('switches to crore once lakh labels would grow too wide', () => {
    const scale = chooseAxisScale([100, 5000, 60000]);
    expect(scale.divisor).toBe(100);
    expect(scale.caption).toBe('crore');
    expect(formatAxisTick(60000, scale)).toBe('600');
  });

  it('switches again for very large figures', () => {
    const scale = chooseAxisScale([1_000_000, 6_000_000_000]);
    expect(scale.divisor).toBe(100_000);
    expect(scale.caption).toBe('thousand crore');
    expect(formatAxisTick(6_000_000_000, scale)).toBe('60000');
  });

  it('never produces the old unreadable tick format', () => {
    const values = [0, 1.5e9, 3e9, 4.5e9, 6e9];
    const scale = chooseAxisScale(values);
    for (const v of values) {
      const tick = formatAxisTick(v, scale);
      expect(tick).not.toMatch(/k$/);
      expect(tick.length).toBeLessThanOrEqual(6);
    }
  });

  it('keeps every tick short at any magnitude', () => {
    for (const max of [5, 50, 900, 9_000, 90_000, 9_000_000, 9_000_000_000]) {
      const scale = chooseAxisScale([0, max]);
      for (const v of [0, max / 4, max / 2, max]) {
        expect(formatAxisTick(v, scale).length).toBeLessThanOrEqual(6);
      }
    }
  });

  it('drops trailing zeros instead of padding them', () => {
    // 50,000 lakh pushes this onto the crore scale, so 100 lakh is 1 crore.
    const scale = chooseAxisScale([0, 50_000]);
    expect(scale.divisor).toBe(100);
    expect(formatAxisTick(100, scale)).toBe('1');
    expect(formatAxisTick(250, scale)).toBe('2.5');
    expect(formatAxisTick(0, scale)).toBe('0');
  });

  it('leaves lakh figures alone when that is the right scale', () => {
    const scale = chooseAxisScale([0, 500]);
    expect(scale.divisor).toBe(1);
    expect(formatAxisTick(100, scale)).toBe('100');
  });

  it('keeps a mid-sized company in lakh rather than switching unnecessarily', () => {
    // The supplied FileSure dataset peaks at ₹1,124.60 lakh. Lakh ticks are
    // four digits there, which is readable, so the axis must not switch.
    const scale = chooseAxisScale([18.4, 96.4, 214.7, 198.3, 412.9, 638, 8.91, 1124.6]);
    expect(scale.divisor).toBe(1);
    expect(scale.caption).toBe('lakh');
    expect(formatAxisTick(1200, scale)).toBe('1200');
  });

  it('handles negatives, which profit charts always have', () => {
    const scale = chooseAxisScale([-2260, 10230]);
    expect(formatAxisTick(-2260, scale)).toBe('-22.6');
  });

  it('ignores nulls rather than treating them as zero', () => {
    expect(chooseAxisScale([null, undefined, 50_000]).divisor).toBe(100);
    expect(chooseAxisScale([null, undefined]).divisor).toBe(1);
  });

  it('sizes the axis gutter to its widest label', () => {
    const small = chooseAxisScale([0, 500]);
    const large = chooseAxisScale([0, 6_000_000_000]);
    const narrow = estimateAxisWidth([0, 500], small);
    const wide = estimateAxisWidth([0, 6_000_000_000], large);
    expect(wide).toBeGreaterThan(narrow);
    expect(narrow).toBeGreaterThanOrEqual(38);
    expect(wide).toBeLessThanOrEqual(88);
  });
});
