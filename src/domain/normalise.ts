import type { Filing, Issue } from './types';
import { formatIsoDate } from './parseDate';

/**
 * Stage 2 — what the records mean as a set.
 *
 * Deduplication, ordering, and cross-record checks. Nothing here edits a
 * value; the only thing removed is a record that is byte-for-byte the same
 * filing as one already kept, and even that is reported.
 */

export type NormaliseResult = {
  filings: Filing[];
  issues: Issue[];
};

/**
 * Signature used to detect a record stored twice. Dates are compared after
 * normalisation, so "29/10/2019" and "2019-10-29" match. This ordering
 * matters: comparing the raw strings would miss the duplicate entirely.
 */
function signatureOf(f: Filing): string {
  const date = f.filed.ok ? f.filed.iso : `invalid:${f.filed.original}`;
  const parts: unknown[] = [f.id, f.form, date, f.financialYear];

  switch (f.form) {
    case 'Accounts':
      parts.push(f.revenue.raw, f.revenue.rawUnitLabel, f.profit.raw, f.note);
      break;
    case 'Annual return':
      parts.push(f.shareholders);
      break;
    case 'Incorporation':
      parts.push(f.directors.join('|'), f.capitalInr);
      break;
    case 'Director joined':
    case 'Director left':
      parts.push(f.name);
      break;
    case 'Loan registered':
    case 'Loan repaid':
      parts.push(f.lender, f.amountInr);
      break;
    case 'Share allotment':
      parts.push(f.shares, f.raisedInr);
      break;
    case 'Other':
      parts.push(f.declaredForm, JSON.stringify(f.details));
      break;
  }
  return JSON.stringify(parts);
}

/** Lower-cased, whitespace-collapsed name, for matching people across records. */
export function normaliseName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalise(input: ReadonlyArray<Filing>): NormaliseResult {
  const issues: Issue[] = [];
  const kept: Filing[] = [];
  const bySignature = new Map<string, Filing>();

  for (const filing of input) {
    const sig = signatureOf(filing);
    const existing = bySignature.get(sig);
    if (existing) {
      issues.push({
        code: 'DUPLICATE_RECORD',
        kind: 'finding',
        severity: 'low',
        confirmed: true,
        title: `${filing.id || 'A record'} appears twice`,
        detail:
          `Two records are identical in every field once the date format is taken into account` +
          (filing.filed.ok && existing.filed.ok && filing.filed.original !== existing.filed.original
            ? ` ("${existing.filed.original}" and "${filing.filed.original}" are the same day).`
            : '.'),
        resolution: 'Counted once. Both source rows are left in the original file.',
        affected: [filing.id || filing.rowKey],
      });
      continue;
    }
    bySignature.set(sig, filing);
    kept.push(filing);
  }

  flagRepeatedIds(kept, issues);
  checkLifecycleOrder(kept, issues);

  const sorted = [...kept].sort(compareByFiledDate);
  reportReordering(kept, sorted, issues);
  return { filings: sorted, issues };
}

/**
 * Records the reordering as a transformation, not a defect.
 *
 * A file is under no obligation to list its records chronologically, so an
 * out-of-order array is not an error. Relying on that order would be, which
 * is why the sort is performed and then disclosed.
 */
function reportReordering(
  original: ReadonlyArray<Filing>,
  sorted: ReadonlyArray<Filing>,
  issues: Issue[],
): void {
  if (original.length < 2) return;

  const moved = sorted.filter((f, i) => original[i]?.rowKey !== f.rowKey);
  if (moved.length === 0) return;

  const names = original
    .filter((f, i) => {
      const target = sorted.findIndex((s) => s.rowKey === f.rowKey);
      return target !== i;
    })
    .map((f) => f.id || f.rowKey);

  issues.push({
    code: 'ORDER_NORMALISED',
    kind: 'transformation',
    severity: 'info',
    confirmed: true,
    title: 'Records were put into filing-date order',
    detail:
      `The file does not list its records in date order — ${names.length} of ${original.length} sit in a different ` +
      `position once sorted by filing date${
        names.length <= 6 ? ` (${names.slice(0, 6).join(', ')})` : ''
      }. Reference numbers do not reliably follow date order either.`,
    resolution:
      'Everything is displayed in filing-date order. Position in the file and the reference number are never used to infer when something happened. ' +
      'This is an ordering change only: no date was altered, and the order of records in the source file is untouched.',
    affected: names.slice(0, 8),
  });
}

/** Filing-date order, with invalid dates last and source order as tie-breaker. */
export function compareByFiledDate(a: Filing, b: Filing): number {
  if (a.filed.ok && b.filed.ok) {
    if (a.filed.time !== b.filed.time) return a.filed.time - b.filed.time;
    return a.sourceIndex - b.sourceIndex;
  }
  if (a.filed.ok) return -1;
  if (b.filed.ok) return 1;
  return a.sourceIndex - b.sourceIndex;
}

/**
 * Two records sharing an id but differing in content. Both are kept — the
 * id simply stops being usable as a unique key, which is why every record
 * also carries a rowKey.
 */
function flagRepeatedIds(filings: ReadonlyArray<Filing>, issues: Issue[]): void {
  const byId = new Map<string, Filing[]>();
  for (const f of filings) {
    if (!f.id) continue;
    const list = byId.get(f.id);
    if (list) list.push(f);
    else byId.set(f.id, [f]);
  }
  for (const [id, group] of byId) {
    if (group.length < 2) continue;
    issues.push({
      code: 'DUPLICATE_ID',
      kind: 'finding',
      severity: 'medium',
      confirmed: true,
      title: `Reference ${id} is used by ${group.length} different records`,
      detail:
        'These records share a reference number but do not contain the same information, so the reference cannot identify a filing on its own.',
      resolution: 'All of them are kept and listed separately. Internal keys are used instead of the reference.',
      affected: [id],
    });
  }
}

/**
 * Paired lifecycle events, matched on their own payload.
 *
 * The pairs are described by form-name suffix, not by company, so the rule
 * works on any dataset using the same vocabulary. A closing event dated
 * before its opening event is reported as an apparent inconsistency: the
 * file gives filing dates, a lender and an amount, but no loan reference
 * and no transaction dates, so two separate facilities of the same size
 * with the same bank cannot be ruled out.
 */
const LIFECYCLE_PAIRS: ReadonlyArray<{
  open: RegExp;
  close: RegExp;
  key: (f: Filing) => string | null;
  noun: string;
}> = [
  {
    open: /\bregistered\b/i,
    close: /\brepaid\b|\bsatisfied\b|\bclosed\b/i,
    key: (f) =>
      f.form === 'Loan registered' || f.form === 'Loan repaid'
        ? `${normaliseName(f.lender)}#${f.amountInr ?? 'unknown'}`
        : null,
    noun: 'loan',
  },
];

function checkLifecycleOrder(filings: ReadonlyArray<Filing>, issues: Issue[]): void {
  for (const pair of LIFECYCLE_PAIRS) {
    const opens = new Map<string, Filing>();
    const closes = new Map<string, Filing>();

    for (const f of filings) {
      if (!f.filed.ok) continue;
      const key = pair.key(f);
      if (key === null) continue;
      if (pair.open.test(f.form)) {
        const prev = opens.get(key);
        if (!prev || f.filed.time < (prev.filed.ok ? prev.filed.time : Infinity)) opens.set(key, f);
      } else if (pair.close.test(f.form)) {
        const prev = closes.get(key);
        if (!prev || f.filed.time < (prev.filed.ok ? prev.filed.time : Infinity)) closes.set(key, f);
      }
    }

    for (const [key, close] of closes) {
      const open = opens.get(key);
      if (!open || !open.filed.ok || !close.filed.ok) continue;
      if (close.filed.time >= open.filed.time) continue;

      const gap = Math.round((open.filed.time - close.filed.time) / 86_400_000);
      issues.push({
        code: 'SEQUENCE_ANOMALY',
        kind: 'finding',
        severity: 'high',
        confirmed: false,
        title: `A ${pair.noun} appears to be closed before it was opened`,
        detail:
          `${close.id || 'A closing record'} (${close.form}, filed ${formatIsoDate(close.filed.iso)}) is dated ${gap} days ` +
          `before ${open.id || 'the opening record'} (${open.form}, filed ${formatIsoDate(open.filed.iso)}), ` +
          `although both name the same party and the same amount.`,
        resolution:
          'Neither date has been changed. Both entries appear on the timeline where their own dates put them, with this warning attached. ' +
          'The dataset records filing dates only — it has no reference number for the facility and no transaction dates — so this may be a mis-keyed date, two separate facilities of the same size, or paperwork filed out of order.',
        affected: [close.id, open.id].filter(Boolean),
      });
    }
  }
}
