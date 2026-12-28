import { buildYearAxis, compareFy, fyEndTime, fyStartYear } from './financialYear';
import { formatIsoDate } from './parseDate';
import type {
  AccountsFiling,
  AnnualReturnFiling,
  Filing,
  FinancialYearRow,
  Issue,
  Unit,
  UnitOverrides,
} from './types';
import { UNIT_LADDER, formatLakh, formatOriginal } from './units';

/**
 * Stage 3 — the year-by-year financial picture.
 *
 * Three rules are deliberate and are the reason this file is not shorter:
 *
 * - A later Accounts record replaces an earlier one only when it carries an
 *   explicit revision marker. Two differing records with no marker are left
 *   unresolved and reported, because recency alone does not establish which
 *   one is authoritative.
 * - A year with no Accounts record is a gap. It is never zero, and the
 *   wording says the dataset contains no filing, not that none was made.
 * - A figure whose scale breaks sharply against both neighbours is flagged
 *   as a suspected unit problem. It is never corrected on its own.
 */

export type FinancialsResult = {
  years: FinancialYearRow[];
  issues: Issue[];
};

/** A collapse this deep followed by a rebound this large suggests a scale error. */
const COLLAPSE_RATIO = 0.1;
const REBOUND_RATIO = 10;
/** After reinterpreting, both year-on-year steps must land inside this band. */
const PLAUSIBLE_MIN = 0.2;
const PLAUSIBLE_MAX = 5;
/** Filing lag beyond the dataset's own median by this much is worth noting. */
const LAG_OUTLIER_DAYS = 60;

export function buildFinancials(
  filings: ReadonlyArray<Filing>,
  overrides: UnitOverrides = {},
): FinancialsResult {
  const issues: Issue[] = [];

  const accounts = filings.filter((f): f is AccountsFiling => f.form === 'Accounts');
  const returns = filings.filter((f): f is AnnualReturnFiling => f.form === 'Annual return');

  const axis = buildYearAxis([
    ...accounts.map((a) => a.financialYear),
    ...returns.map((r) => r.financialYear),
  ]);

  const accountsByYear = groupBy(accounts, (a) => a.financialYear);
  const returnsByYear = groupBy(returns, (r) => r.financialYear);

  const rows: FinancialYearRow[] = axis.map((financialYear) => {
    const candidates = [...(accountsByYear.get(financialYear) ?? [])].sort(byFiledTime);
    const annualReturn = pickLatest(returnsByYear.get(financialYear) ?? []);

    const resolved = resolveYear(financialYear, candidates, issues);

    const revenue = resolved.effective?.revenue.lakh ?? null;
    const profit = resolved.effective?.profit.lakh ?? null;
    const marginPct =
      revenue !== null && profit !== null && revenue !== 0 ? (profit / revenue) * 100 : null;

    return {
      financialYear,
      startYear: fyStartYear(financialYear),
      status: resolved.status,
      effective: resolved.effective,
      superseded: resolved.superseded,
      conflicting: resolved.conflicting,
      marginPct,
      shareholders: annualReturn?.shareholders ?? null,
      annualReturn,
      unitSuspect: false,
    };
  });

  rows.sort((a, b) => compareFy(a.financialYear, b.financialYear));

  reportUnitNormalisation(accounts, issues);
  reportMissingYears(rows, issues);
  const flagged = detectUnitAnomalies(rows, overrides, issues);
  reportFilingLag(accounts, issues);

  const withFlags = rows.map((r) => (flagged.has(r.financialYear) ? { ...r, unitSuspect: true } : r));

  return { years: withFlags, issues };
}

/* ------------------------------------------------------------------ */

function byFiledTime(a: AccountsFiling, b: AccountsFiling): number {
  const ta = a.filed.ok ? a.filed.time : Number.POSITIVE_INFINITY;
  const tb = b.filed.ok ? b.filed.time : Number.POSITIVE_INFINITY;
  if (ta !== tb) return ta - tb;
  return a.sourceIndex - b.sourceIndex;
}

function groupBy<T>(items: ReadonlyArray<T>, key: (t: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

function pickLatest<T extends { filed: { ok: boolean }; sourceIndex: number }>(
  items: ReadonlyArray<T>,
): T | null {
  if (items.length === 0) return null;
  return [...items].sort((a, b) =>
    byFiledTime(a as unknown as AccountsFiling, b as unknown as AccountsFiling),
  )[items.length - 1] as T;
}

/** True when two Accounts records disagree on any reported figure. */
function figuresDiffer(a: AccountsFiling, b: AccountsFiling): boolean {
  return (
    a.revenue.raw !== b.revenue.raw ||
    a.profit.raw !== b.profit.raw ||
    a.revenue.rawUnitLabel !== b.revenue.rawUnitLabel
  );
}

type Resolution = {
  status: FinancialYearRow['status'];
  effective: AccountsFiling | null;
  superseded: AccountsFiling[];
  conflicting: AccountsFiling[];
};

function resolveYear(
  financialYear: string,
  candidates: ReadonlyArray<AccountsFiling>,
  issues: Issue[],
): Resolution {
  if (candidates.length === 0) {
    return { status: 'no-filing', effective: null, superseded: [], conflicting: [] };
  }

  if (candidates.length === 1) {
    return { status: 'reported', effective: candidates[0]!, superseded: [], conflicting: [] };
  }

  const revisions = candidates.filter((c) => c.revised);

  if (revisions.length > 0) {
    // Latest explicitly-marked revision wins. Everything else is shown as
    // superseded rather than dropped.
    const effective = [...revisions].sort(byFiledTime)[revisions.length - 1]!;
    const superseded = candidates.filter((c) => c.rowKey !== effective.rowKey);

    for (const old of superseded) {
      issues.push({
        code: 'AMENDED_FILING',
        kind: 'finding',
        severity: 'medium',
        confirmed: true,
        title: `FY ${financialYear} accounts were revised`,
        detail:
          `${old.id || 'An earlier filing'} reported revenue of ${formatOriginal(old.revenue)} and profit of ` +
          `${formatOriginal(old.profit)}. ${effective.id || 'A later filing'}, marked "${effective.note ?? 'Revised'}" and filed ` +
          `${effective.filed.ok ? formatIsoDate(effective.filed.iso) : 'later'}, reports ` +
          `${formatOriginal(effective.revenue)} and ${formatOriginal(effective.profit)}.`,
        resolution:
          'The revised filing is used for all charts and totals because it is explicitly marked as a revision. The earlier figures remain visible in the year-wise table.',
        affected: [old.id, effective.id, financialYear].filter(Boolean),
      });
    }

    return { status: 'revised', effective, superseded, conflicting: [] };
  }

  // No revision marker anywhere. If the figures agree, any of them will do.
  const first = candidates[0]!;
  const allAgree = candidates.every((c) => !figuresDiffer(c, first));
  if (allAgree) {
    return {
      status: 'reported',
      effective: first,
      superseded: candidates.slice(1),
      conflicting: [],
    };
  }

  // Figures disagree and nothing says which filing supersedes which.
  // Recency is not treated as authority, so the year is left unresolved.
  issues.push({
    code: 'CONFLICTING_ACCOUNTS',
    kind: 'finding',
    severity: 'high',
    confirmed: true,
    title: `FY ${financialYear} has ${candidates.length} Accounts filings that disagree`,
    detail:
      `${candidates
        .map(
          (c) =>
            `${c.id || 'a record'} (filed ${
              c.filed.ok ? formatIsoDate(c.filed.iso) : 'date unusable'
            }) reports revenue ${formatOriginal(c.revenue)} and profit ${formatOriginal(c.profit)}`,
        )
        .join('; ')}. None of them is marked as a revision.`,
    resolution:
      'No figure is shown for this year, because nothing in the data establishes which filing is authoritative. ' +
      'All versions are listed side by side in the year-wise table so the difference can be checked against the source documents. ' +
      'The later filing is not assumed to be correct.',
    affected: [...candidates.map((c) => c.id).filter(Boolean), financialYear],
  });

  return { status: 'conflicted', effective: null, superseded: [], conflicting: [...candidates] };
}

/* ------------------------------------------------------------------ */

/**
 * Records the unit conversion as a transformation, not a defect.
 *
 * Filing in crores one year and lakhs the next is normal practice, not an
 * error in the filing. What would be an error is comparing the two numbers
 * without saying that one was rescaled, so the conversion is disclosed with
 * the arithmetic spelled out.
 */
function reportUnitNormalisation(
  accounts: ReadonlyArray<AccountsFiling>,
  issues: Issue[],
): void {
  const unitsSeen = new Map<string, string[]>();
  for (const a of accounts) {
    const label = a.revenue.rawUnitLabel;
    if (!label) continue;
    const list = unitsSeen.get(label);
    if (list) list.push(a.financialYear);
    else unitsSeen.set(label, [a.financialYear]);
  }
  if (unitsSeen.size === 0) return;

  const converted = [...unitsSeen.entries()].filter(([u]) => u !== 'lakhs');
  if (unitsSeen.size === 1 && converted.length === 0) return;

  const breakdown = [...unitsSeen.entries()]
    .map(([unit, years]) => `${unit} in ${years.map((y) => `FY ${y}`).join(', ')}`)
    .join('; ');

  const maths = converted
    .map(([unit]) =>
      unit === 'crores'
        ? 'crores were multiplied by 100'
        : unit === 'rupees'
          ? 'rupees were divided by 1,00,000'
          : `${unit} could not be converted`,
    )
    .join(' and ');

  issues.push({
    code: 'UNITS_NORMALISED',
    kind: 'transformation',
    severity: 'info',
    confirmed: true,
    title:
      unitsSeen.size > 1
        ? `Figures were filed in ${unitsSeen.size} different units and converted to one scale`
        : 'Figures were converted to a common scale',
    detail:
      `The Accounts filings use ${breakdown}. Comparing them directly would be meaningless, so every ` +
      `figure is shown in lakhs: ${maths}.`,
    resolution:
      'This is a change of scale, not a change of value, and it is not a fault in the filings. ' +
      'Each original figure and its original unit are shown beside the converted value in the year-wise table, so the arithmetic can be checked.',
    affected: [...unitsSeen.keys()],
  });
}

function reportMissingYears(rows: ReadonlyArray<FinancialYearRow>, issues: Issue[]): void {
  const missing = rows.filter((r) => r.status === 'no-filing').map((r) => r.financialYear);
  if (missing.length === 0) return;

  issues.push({
    code: 'MISSING_YEAR',
    kind: 'finding',
    severity: 'high',
    confirmed: true,
    title:
      missing.length === 1
        ? `No accounts in this dataset for FY ${missing[0]}`
        : `No accounts in this dataset for ${missing.length} financial years`,
    detail:
      `The supplied records run from FY ${rows[0]?.financialYear} to FY ${
        rows[rows.length - 1]?.financialYear
      }, but contain no Accounts filing for ${missing.join(', ')}. ` +
      'This means the dataset does not include a filing for that period. It does not establish whether one was made.',
    resolution:
      'The year is shown as a gap with no figures. The charts break the line across it rather than dropping to zero, and year-on-year comparisons that would span the gap are labelled as spanning it.',
    affected: missing,
  });
}

/**
 * The value a figure has when read exactly as filed, ignoring any
 * reinterpretation the reader has switched on.
 *
 * Detection must use this rather than the displayed value. Running it on
 * overridden figures would make the warning vanish the moment the
 * alternative reading is applied — which would both drop the "hypothetical"
 * label and leave no control to switch it back off.
 */
function asFiledLakh(money: AccountsFiling['revenue']): number | null {
  if (money.raw === null || money.rawUnit === null) return null;
  return money.raw * unitMultiplier(money.rawUnit);
}

/**
 * Looks for a figure whose magnitude breaks against both of its neighbours
 * in a way that a one-step unit change would explain. Keyed on the shape of
 * the series, so it applies to any company's data rather than to a
 * particular year.
 */
function detectUnitAnomalies(
  rows: ReadonlyArray<FinancialYearRow>,
  overrides: UnitOverrides,
  issues: Issue[],
): Set<string> {
  const flagged = new Set<string>();
  const usable = rows.filter(
    (r): r is FinancialYearRow & { effective: AccountsFiling } =>
      r.effective !== null && asFiledLakh(r.effective.revenue) !== null,
  );

  for (let i = 1; i < usable.length - 1; i += 1) {
    const prev = usable[i - 1]!;
    const curr = usable[i]!;
    const next = usable[i + 1]!;

    const p = asFiledLakh(prev.effective.revenue)!;
    const c = asFiledLakh(curr.effective.revenue)!;
    const n = asFiledLakh(next.effective.revenue)!;
    if (p <= 0 || c <= 0 || n <= 0) continue;

    const fall = c / p;
    const rise = n / c;
    if (!(fall < COLLAPSE_RATIO && rise > REBOUND_RATIO)) continue;

    const declared = curr.effective.revenue.rawUnit;
    if (!declared) continue;

    const candidate = findPlausibleUnit(curr.effective.revenue.raw!, declared, p, n);
    if (!candidate) continue;

    flagged.add(curr.financialYear);

    const applied = overrides[curr.financialYear];
    const suggestedLakh = curr.effective.revenue.raw! * unitMultiplier(candidate);

    issues.push({
      code: 'UNIT_SUSPECT',
      kind: 'finding',
      severity: 'high',
      confirmed: false,
      title: `FY ${curr.financialYear} revenue may be recorded in the wrong unit`,
      detail:
        `Read exactly as filed, revenue for FY ${curr.financialYear} is ${formatLakh(c)}. That is ` +
        `${formatPctChange(fall)} against FY ${prev.financialYear} (${formatLakh(p)}) and is followed by ` +
        `${formatPctChange(rise)} into FY ${next.financialYear} (${formatLakh(n)}). ` +
        `If the figure were read as ${candidate} instead of ${declared}, it would be ${formatLakh(suggestedLakh)}, ` +
        `which sits between its neighbours. ` +
        `Note that the profit margin is the same under either reading, because a margin is a ratio — only the size of the figure is evidence here.`,
      resolution: applied
        ? `You have chosen to read this year as ${applied}. The charts and table show that interpretation, marked as a hypothetical. The source file is unchanged.`
        : 'The figure is shown exactly as filed. Nothing has been corrected. A clearly-labelled alternative reading can be switched on from the warning above the charts.',
      affected: [curr.effective.id, curr.financialYear].filter(Boolean),
      suggestion: { financialYear: curr.financialYear, unit: candidate },
    });
  }

  return flagged;
}

function unitMultiplier(unit: Unit): number {
  return unit === 'rupees' ? 1 / 100_000 : unit === 'lakhs' ? 1 : 100;
}

/** Tries each other unit and returns one that puts the value between its neighbours. */
function findPlausibleUnit(raw: number, declared: Unit, prev: number, next: number): Unit | null {
  for (const candidate of UNIT_LADDER) {
    if (candidate === declared) continue;
    const value = raw * unitMultiplier(candidate);
    if (value <= 0) continue;
    const fall = value / prev;
    const rise = next / value;
    if (fall >= PLAUSIBLE_MIN && fall <= PLAUSIBLE_MAX && rise >= PLAUSIBLE_MIN && rise <= PLAUSIBLE_MAX) {
      return candidate;
    }
  }
  return null;
}

function formatPctChange(ratio: number): string {
  const pct = (ratio - 1) * 100;
  if (pct >= 1000) return `a rise of about ${Math.round(pct / 100) * 100}%`;
  return `${pct >= 0 ? 'a rise' : 'a fall'} of ${Math.abs(pct).toFixed(1)}%`;
}

/**
 * Compares each Accounts filing's lag against the dataset's own median.
 * This is a description of the pattern in the data, not a legal judgement:
 * the dashboard has no filing deadlines and makes no claim about them.
 */
function reportFilingLag(accounts: ReadonlyArray<AccountsFiling>, issues: Issue[]): void {
  const lags: Array<{ filing: AccountsFiling; days: number }> = [];

  for (const a of accounts) {
    if (!a.filed.ok) continue;
    const end = fyEndTime(a.financialYear);
    if (end === null) continue;
    lags.push({ filing: a, days: Math.round((a.filed.time - end) / 86_400_000) });
  }

  if (lags.length < 3) return;

  const sorted = [...lags].map((l) => l.days).sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? ((sorted[mid - 1]! + sorted[mid]!) / 2) : sorted[mid]!;

  for (const { filing, days } of lags) {
    if (days <= median + LAG_OUTLIER_DAYS) continue;
    issues.push({
      code: 'FILING_LAG_OUTLIER',
      kind: 'finding',
      severity: 'info',
      confirmed: true,
      title: `FY ${filing.financialYear} accounts were filed later than this company's usual pattern`,
      detail:
        `This filing arrived ${days} days after the 31 March year end. Across the other Accounts filings in this dataset the ` +
        `typical gap is ${Math.round(median)} days, so this one is about ${Math.round(days - median)} days later than usual. ` +
        'This is a comparison against the company\'s own filing history only. It is not a statement about any statutory deadline.',
      resolution: 'Noted against the year on the timeline. No figure is affected.',
      affected: [filing.id, filing.financialYear].filter(Boolean),
    });
  }
}
