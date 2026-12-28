import { formatIsoDate } from './parseDate';
import type { Filing, Issue, TimelineEntry } from './types';
import { formatOriginal, formatRupees } from './units';
import { normaliseName } from './normalise';

/**
 * Stage 4 — the chronological story of filings.
 *
 * Every entry is placed by its filing date. Where a filing also reports on a
 * period, that period is carried separately on the entry so the interface
 * can show both without conflating them.
 */

export function buildTimeline(
  filings: ReadonlyArray<Filing>,
  issues: ReadonlyArray<Issue>,
): TimelineEntry[] {
  const byRecord = indexIssuesByRecord(issues, filings);

  return filings
    .filter((f) => f.filed.ok)
    .map((filing) => ({
      rowKey: filing.rowKey,
      filedYear: filing.filed.ok ? Number(filing.filed.iso.slice(0, 4)) : null,
      filing,
      summary: describe(filing),
      coversFinancialYear: filing.kind === 'periodic' ? filing.financialYear : null,
      issueCodes: byRecord.get(filing.rowKey) ?? [],
    }));
}

/** One line describing a filing, built from the record's own fields. */
export function describe(filing: Filing): string {
  switch (filing.form) {
    case 'Incorporation': {
      const who =
        filing.directors.length > 0
          ? ` with ${listNames(filing.directors.map(shortName))} as director${
              filing.directors.length > 1 ? 's' : ''
            }`
          : '';
      const capital =
        filing.capitalInr !== null ? ` and ${formatRupees(filing.capitalInr)} of share capital` : '';
      return `The company was incorporated${who}${capital}.`;
    }
    case 'Accounts': {
      const rev = formatOriginal(filing.revenue);
      const profit = filing.profit.raw;
      const outcome =
        profit === null
          ? 'profit not reported'
          : profit < 0
            ? `a loss of ${formatOriginal(filing.profit).replace('-', '')}`
            : `a profit of ${formatOriginal(filing.profit)}`;
      const revised = filing.revised ? ' This filing is marked as a revision.' : '';
      return `Accounts for FY ${filing.financialYear}: revenue of ${rev} and ${outcome}.${revised}`;
    }
    case 'Annual return':
      return filing.shareholders === null
        ? `Annual return for FY ${filing.financialYear}.`
        : `Annual return for FY ${filing.financialYear}, recording ${filing.shareholders} shareholder${
            filing.shareholders === 1 ? '' : 's'
          }.`;
    case 'Share allotment': {
      const shares = filing.shares !== null ? `${filing.shares.toLocaleString('en-IN')} shares` : 'shares';
      const raised = filing.raisedInr !== null ? ` raising ${formatRupees(filing.raisedInr)}` : '';
      const price =
        filing.shares !== null && filing.raisedInr !== null && filing.shares > 0
          ? ` (${formatRupees(Math.round((filing.raisedInr / filing.shares) * 100) / 100)} per share)`
          : '';
      return `Allotted ${shares}${raised}${price}.`;
    }
    case 'Loan registered':
      return `A charge was registered for ${formatRupees(filing.amountInr)}${
        filing.lender ? ` with ${shortName(filing.lender)}` : ''
      }.`;
    case 'Loan repaid':
      return `A charge of ${formatRupees(filing.amountInr)}${
        filing.lender ? ` with ${shortName(filing.lender)}` : ''
      } was recorded as repaid.`;
    case 'Director joined':
      return filing.name ? `${shortName(filing.name)} joined the board.` : 'A director joined the board.';
    case 'Director left':
      return filing.name ? `${shortName(filing.name)} left the board.` : 'A director left the board.';
    case 'Other': {
      const extras = filing.details
        .map((d) => `${shortName(d.label)}: ${shortName(d.value)}`)
        .join(', ');
      return `${shortName(filing.declaredForm)}${extras ? ` — ${extras}` : ''}.`;
    }
  }
}

/**
 * Trims a name for a one-line summary. Filing data can carry names thousands
 * of characters long; the full value stays in the record, but a timeline
 * entry is a single line and must look like one.
 */
const MAX_NAME = 60;

export function shortName(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > MAX_NAME ? `${trimmed.slice(0, MAX_NAME)}…` : trimmed;
}

function listNames(names: ReadonlyArray<string>): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0]!;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Maps issues back onto the records they name, so warnings appear in context. */
function indexIssuesByRecord(
  issues: ReadonlyArray<Issue>,
  filings: ReadonlyArray<Filing>,
): Map<string, Issue['code'][]> {
  const idToRowKeys = new Map<string, string[]>();
  for (const f of filings) {
    if (!f.id) continue;
    const list = idToRowKeys.get(f.id);
    if (list) list.push(f.rowKey);
    else idToRowKeys.set(f.id, [f.rowKey]);
  }

  const result = new Map<string, Issue['code'][]>();
  for (const issue of issues) {
    for (const ref of issue.affected) {
      const rowKeys = idToRowKeys.get(ref);
      if (!rowKeys) continue;
      for (const rk of rowKeys) {
        const list = result.get(rk);
        if (list) {
          if (!list.includes(issue.code)) list.push(issue.code);
        } else {
          result.set(rk, [issue.code]);
        }
      }
    }
  }
  return result;
}

/**
 * Rebuilds the board from the incorporation record plus every subsequent
 * joined/left event, in filing-date order. People are matched by name,
 * because the dataset carries no director identifiers.
 */
export function buildDirectorRoster(filings: ReadonlyArray<Filing>): {
  founding: string[];
  current: string[];
  unmatchedDepartures: string[];
} {
  const founding: string[] = [];
  const roster = new Map<string, string>(); // normalised -> display name
  const unmatchedDepartures: string[] = [];

  for (const f of filings) {
    if (f.form === 'Incorporation') {
      for (const d of f.directors) {
        if (!d) continue;
        founding.push(d);
        roster.set(normaliseName(d), d);
      }
    } else if (f.form === 'Director joined') {
      if (f.name) roster.set(normaliseName(f.name), f.name);
    } else if (f.form === 'Director left') {
      if (!f.name) continue;
      const key = normaliseName(f.name);
      if (roster.has(key)) roster.delete(key);
      else unmatchedDepartures.push(f.name);
    }
  }

  return { founding, current: [...roster.values()], unmatchedDepartures };
}

export function formatFiledDate(filing: Filing): string {
  return filing.filed.ok ? formatIsoDate(filing.filed.iso) : 'date unusable';
}
