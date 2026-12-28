/**
 * Financial-year label handling.
 *
 * A financial year label like "2018-19" is treated as an opaque, sortable
 * key. It is never converted into a single calendar year for display,
 * because that would let a reader confuse the reporting period with the
 * date the paperwork was filed.
 *
 * The 31 March year end is an Indian convention, used only to measure how
 * long after a year end a filing arrived. It is not used to judge whether a
 * filing was legally late — the dashboard compares each lag against the
 * dataset's own typical lag instead.
 */

const FY_LABEL = /^(\d{4})-(\d{2})$/;

/** Month and day the financial year is assumed to end on. Convention, not law. */
export const FY_END_MONTH = 3;
export const FY_END_DAY = 31;

/** Returns the starting calendar year, or null if the label is a different shape. */
export function fyStartYear(label: string): number | null {
  const m = FY_LABEL.exec(label.trim());
  if (!m) return null;
  const start = Number(m[1]);
  const endShort = Number(m[2]);
  const expected = (start + 1) % 100;
  // "2018-19" is consistent; "2018-25" is not, so it is left unparsed
  // rather than guessed at.
  if (endShort !== expected) return null;
  return start;
}

/** Builds the label for a starting year: 2018 -> "2018-19", 1999 -> "1999-00". */
export function fyLabel(startYear: number): string {
  const end = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${end}`;
}

/** UTC timestamp of the assumed year end for a label, or null. */
export function fyEndTime(label: string): number | null {
  const start = fyStartYear(label);
  if (start === null) return null;
  return Date.UTC(start + 1, FY_END_MONTH - 1, FY_END_DAY);
}

/** Human-readable period, e.g. "1 Apr 2018 – 31 Mar 2019". */
export function fyPeriod(label: string): string | null {
  const start = fyStartYear(label);
  if (start === null) return null;
  return `1 Apr ${start} – 31 Mar ${start + 1}`;
}

/**
 * Produces the continuous run of labels between the earliest and latest
 * parseable years. Labels that do not fit the YYYY-YY pattern are appended
 * afterwards, in their original order, so unusual data is shown rather than
 * dropped.
 */
export function buildYearAxis(labels: ReadonlyArray<string>): string[] {
  const seen = new Set(labels);
  const parseable: number[] = [];
  const unparseable: string[] = [];

  for (const label of seen) {
    const start = fyStartYear(label);
    if (start === null) unparseable.push(label);
    else parseable.push(start);
  }

  if (parseable.length === 0) return unparseable.sort();

  const min = Math.min(...parseable);
  const max = Math.max(...parseable);
  const axis: string[] = [];
  for (let y = min; y <= max; y += 1) axis.push(fyLabel(y));
  return [...axis, ...unparseable.sort()];
}

/** Sort comparator for financial-year labels. Unparseable labels sort last. */
export function compareFy(a: string, b: string): number {
  const sa = fyStartYear(a);
  const sb = fyStartYear(b);
  if (sa === null && sb === null) return a.localeCompare(b);
  if (sa === null) return 1;
  if (sb === null) return -1;
  return sa - sb;
}
