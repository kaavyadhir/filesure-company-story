import type { Money, Unit } from './types';

/**
 * Unit handling.
 *
 * The source mixes three units across Accounts records: rupees, lakhs and
 * crores. Everything is normalised to lakhs for comparison, but the raw
 * value and its declared unit are always carried along so the interface can
 * show what the filing actually said.
 */

export const UNITS: ReadonlyArray<Unit> = ['rupees', 'lakhs', 'crores'];

/** Multiplier that converts a value in the given unit into lakhs. */
export const UNIT_TO_LAKH: Readonly<Record<Unit, number>> = {
  rupees: 1 / 100_000,
  lakhs: 1,
  crores: 100,
};

/** Ordered smallest to largest. Used when proposing an alternative reading. */
export const UNIT_LADDER: ReadonlyArray<Unit> = ['rupees', 'lakhs', 'crores'];

export function isUnit(value: unknown): value is Unit {
  return typeof value === 'string' && (UNITS as ReadonlyArray<string>).includes(value);
}

export function toLakh(value: number, unit: Unit): number {
  return value * UNIT_TO_LAKH[unit];
}

/**
 * Builds a Money value. `lakh` is null whenever the figure cannot be
 * normalised, which keeps "not known" distinct from zero everywhere
 * downstream.
 */
export function makeMoney(
  rawValue: unknown,
  declaredUnit: unknown,
  override?: Unit,
): Money {
  const rawUnitLabel = typeof declaredUnit === 'string' ? declaredUnit : null;
  const rawUnit = isUnit(declaredUnit) ? declaredUnit : null;
  const raw = typeof rawValue === 'number' && Number.isFinite(rawValue) ? rawValue : null;

  if (raw === null) {
    return { raw: null, rawUnit, rawUnitLabel, lakh: null, overridden: false };
  }

  if (override) {
    return {
      raw,
      rawUnit,
      rawUnitLabel,
      lakh: toLakh(raw, override),
      overridden: true,
      overrideUnit: override,
    };
  }

  if (rawUnit === null) {
    return { raw, rawUnit: null, rawUnitLabel, lakh: null, overridden: false };
  }

  return { raw, rawUnit, rawUnitLabel, lakh: toLakh(raw, rawUnit), overridden: false };
}

/** A plain-rupee amount, for the `*_inr` fields that carry their unit in the key name. */
export function rupeesToLakh(value: number | null): number | null {
  return value === null ? null : value / 100_000;
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

const inGrouping = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inGroupingWhole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** "₹1,124.60 L" — the normalised display used throughout the dashboard. */
export function formatLakh(value: number | null): string {
  if (value === null) return '—';
  return `₹${inGrouping.format(value)} L`;
}

/** Adds a crore reading for large figures, which CAs tend to read faster. */
export function formatLakhWithCrore(value: number | null): string {
  if (value === null) return '—';
  const base = formatLakh(value);
  if (Math.abs(value) >= 100) {
    return `${base} (₹${inGrouping.format(value / 100)} Cr)`;
  }
  return base;
}

/** Plain rupees with Indian digit grouping, e.g. "₹1,20,00,000". */
export function formatRupees(value: number | null): string {
  if (value === null) return '—';
  return `₹${inGroupingWhole.format(value)}`;
}

/** The figure exactly as the filing wrote it, with its own unit. */
export function formatOriginal(money: Money): string {
  if (money.raw === null) return '—';
  const unit = money.rawUnitLabel ?? 'unit not stated';
  const num = Number.isInteger(money.raw)
    ? inGroupingWhole.format(money.raw)
    : inGrouping.format(money.raw);
  return `${num} ${unit}`;
}

export function formatPercent(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value >= 0 ? '' : '−'}${Math.abs(value).toFixed(digits)}%`;
}

export function formatSignedLakh(value: number | null): string {
  if (value === null) return '—';
  const sign = value < 0 ? '−' : '';
  return `${sign}₹${inGrouping.format(Math.abs(value))} L`;
}

/* ------------------------------------------------------------------ */
/* Chart axis scaling                                                  */
/* ------------------------------------------------------------------ */

/**
 * Which unit a chart axis should be drawn in.
 *
 * Everything is normalised to lakhs, but a company reporting tens of
 * thousands of crores produces seven-digit lakh figures, and a tick reading
 * "1500000.0k" is both unreadable and wider than any sensible axis gutter.
 * One unit is chosen for the whole axis from its largest value, so every
 * tick is short and all of them share a scale.
 */
export type AxisScale = {
  /** Divide a value in lakhs by this to get the displayed number. */
  divisor: number;
  /** Unit name for the axis caption, e.g. "crore". */
  caption: string;
};

const LAKH_SCALE: AxisScale = { divisor: 1, caption: 'lakh' };
const CRORE_SCALE: AxisScale = { divisor: 100, caption: 'crore' };
const THOUSAND_CRORE_SCALE: AxisScale = { divisor: 100_000, caption: 'thousand crore' };

export function chooseAxisScale(values: ReadonlyArray<number | null | undefined>): AxisScale {
  let max = 0;
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const abs = Math.abs(v);
    if (abs > max) max = abs;
  }
  // Thresholds are set so the largest tick stays about four digits. Lakh is
  // kept as long as it reads cleanly, because switching unit unnecessarily
  // is its own kind of confusion — a company turning over ₹11 crore is
  // easier to read as 1,200 lakh than as 11.2 crore on a four-tick axis.
  if (max >= 1_000_000) return THOUSAND_CRORE_SCALE;
  if (max >= 10_000) return CRORE_SCALE;
  return LAKH_SCALE;
}

/** A single axis tick: short, with no trailing zeros. */
export function formatAxisTick(value: number, scale: AxisScale): string {
  const scaled = value / scale.divisor;
  if (scaled === 0) return '0';
  const abs = Math.abs(scaled);
  const text = abs >= 100 ? scaled.toFixed(0) : abs >= 10 ? scaled.toFixed(1) : scaled.toFixed(2);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}

/**
 * Gutter width for the axis, sized to its widest tick.
 *
 * A fixed width either clips long labels or wastes space on short ones.
 * This measures the labels the axis will actually draw, approximating a
 * digit at about 7px at the chart's font size.
 */
export function estimateAxisWidth(
  values: ReadonlyArray<number | null | undefined>,
  scale: AxisScale,
): number {
  let longest = 1;
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const len = formatAxisTick(v, scale).length;
    if (len > longest) longest = len;
  }
  return Math.min(88, Math.max(38, longest * 7 + 14));
}
