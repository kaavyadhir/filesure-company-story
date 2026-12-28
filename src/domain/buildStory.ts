import { buildDirectorRoster, shortName } from './buildTimeline';
import { formatIsoDate } from './parseDate';
import type {
  Filing,
  FinancialYearRow,
  Issue,
  LoanFiling,
  ShareAllotmentFiling,
  Story,
  StoryParagraph,
} from './types';
import { formatLakh, formatRupees, formatSignedLakh } from './units';

/**
 * Stage 5 — the one-minute summary.
 *
 * Every sentence is assembled from the validated data. Nothing about this
 * company is written into the code.
 *
 * The trend wording is produced by counting the actual rises and falls in
 * the series rather than by picking an adjective. That is deliberate: a
 * phrase like "grew steadily" cannot survive contact with a year that falls,
 * and the counting approach cannot produce it when the data disagrees.
 *
 * The profit figure is called "Profit" throughout, because the dataset does
 * not say whether it is before or after tax.
 */

/**
 * `position` is the row's index in the full year axis, gaps included. It is
 * the only thing that distinguishes a real year-on-year step from one that
 * jumps a year with no figures, and it must survive the filtering below —
 * compacting the series first and then treating adjacent entries as
 * consecutive silently invents comparisons that the data cannot support.
 */
type UsableYear = FinancialYearRow & { revenue: number; position: number };

type Step = {
  from: UsableYear;
  to: UsableYear;
  change: number;
  /** 0 for a true year-on-year step; otherwise how many years were skipped. */
  skipped: number;
};

export function buildStory(
  filings: ReadonlyArray<Filing>,
  years: ReadonlyArray<FinancialYearRow>,
  issues: ReadonlyArray<Issue>,
): Story {
  const paragraphs: StoryParagraph[] = [];

  const origin = originParagraph(filings);
  if (origin) paragraphs.push({ id: 'origin', text: origin });

  const revenue = revenueParagraph(years);
  if (revenue) paragraphs.push({ id: 'revenue', text: revenue });

  const profit = profitParagraph(years);
  if (profit) paragraphs.push({ id: 'profit', text: profit });

  const structure = structureParagraph(filings, years);
  if (structure) paragraphs.push({ id: 'structure', text: structure });

  return { paragraphs, caveats: buildCaveats(years, issues) };
}

/* ------------------------------------------------------------------ */

function originParagraph(filings: ReadonlyArray<Filing>): string | null {
  const inc = filings.find((f) => f.form === 'Incorporation');
  const roster = buildDirectorRoster(filings);

  if (!inc) {
    if (roster.current.length === 0) return null;
    return `The most recent board these filings record is ${list(roster.current)}.`;
  }

  const when = inc.filed.ok ? formatIsoDate(inc.filed.iso) : 'a date that could not be read';
  const capital =
    inc.form === 'Incorporation' && inc.capitalInr !== null
      ? ` with ${formatRupees(inc.capitalInr)} of share capital`
      : '';
  const founders =
    inc.form === 'Incorporation' && inc.directors.length > 0
      ? `, founded by ${list(inc.directors)}`
      : '';

  let text = `The company was incorporated on ${when}${capital}${founders}.`;

  const changed =
    roster.founding.length > 0 &&
    (roster.current.length !== roster.founding.length ||
      roster.current.some((c) => !roster.founding.includes(c)));

  if (changed) {
    // Filings record the board as at the last change that was filed. They do
    // not establish who sits on it now, so the wording does not claim that.
    text += ` The most recent board these filings record is ${list(roster.current)}.`;
  }
  return text;
}

function usableYears(years: ReadonlyArray<FinancialYearRow>): UsableYear[] {
  return years
    .map((y, position) => ({ ...y, position }))
    .filter((y) => y.effective !== null && y.effective.revenue.lakh !== null)
    .map((y) => ({ ...y, revenue: y.effective!.revenue.lakh! }));
}

/** Pairs each usable year with the one before it, recording any years skipped. */
function buildSteps(usable: ReadonlyArray<UsableYear>): Step[] {
  return usable.slice(1).map((to, i) => {
    const from = usable[i]!;
    return {
      from,
      to,
      change: to.revenue - from.revenue,
      skipped: to.position - from.position - 1,
    };
  });
}

/** Spanning comparisons named one by one before they are counted instead. */
const SPANS_NAMED = 2;

function describeSpan(step: Step): string {
  const years = step.skipped + 1;
  const word = `${numberWord(years)}-year`;
  return (
    `FY ${step.from.financialYear} to FY ${step.to.financialYear} is a ${word} change, from ` +
    `${describeFigure(step.from)} to ${describeFigure(step.to)}, because ` +
    `${step.skipped === 1 ? 'the year between them has' : `the ${step.skipped} years between them have`} ` +
    'no figures in this dataset. It is not a year-on-year comparison.'
  );
}

function revenueParagraph(years: ReadonlyArray<FinancialYearRow>): string | null {
  const usable = usableYears(years);
  if (usable.length === 0) {
    return 'No revenue figure in this dataset could be placed on a comparable scale, so no revenue trend can be described.';
  }

  const first = usable[0]!;
  const last = usable[usable.length - 1]!;

  if (usable.length === 1) {
    return `Revenue is reported for one year only, FY ${first.financialYear}, at ${describeFigure(first)}.`;
  }

  const steps = buildSteps(usable);
  // Only adjacent years can be compared year on year. A pair separated by a
  // year with no figures is a multi-year change and is reported as one.
  const consecutive = steps.filter((s) => s.skipped === 0);
  const spanning = steps.filter((s) => s.skipped > 0);

  let text = `Revenue moved from ${describeFigure(first)} in FY ${first.financialYear} to ${describeFigure(
    last,
  )} in FY ${last.financialYear}.`;

  if (consecutive.length === 0) {
    text +=
      ' No two consecutive years both carry a figure in this dataset, so no year-on-year comparison can be made.';
    if (spanning.length <= SPANS_NAMED) {
      for (const step of spanning) text += ` ${describeSpan(step)}`;
    } else {
      text += ` The ${spanning.length} comparisons that are possible each skip one or more years.`;
    }
    return text;
  }

  const ups = consecutive.filter((s) => s.change > 0).length;
  const downs = consecutive.filter((s) => s.change < 0).length;
  const flat = consecutive.length - ups - downs;

  let shape: string;
  if (downs === 0 && flat === 0) {
    shape = `rose in every one of the ${consecutive.length} year-on-year comparisons available`;
  } else if (ups === 0 && flat === 0) {
    shape = `fell in every one of the ${consecutive.length} year-on-year comparisons available`;
  } else {
    const parts = [`rose in ${ups}`];
    if (downs > 0) parts.push(`fell in ${downs}`);
    if (flat > 0) parts.push(`was unchanged in ${flat}`);
    shape = `${parts.join(', ')} of the ${consecutive.length} year-on-year comparisons available`;
  }

  text += ` Across the years on record it ${shape}.`;

  // Spanning comparisons are named individually only while there are a
  // couple of them. A dataset with many gaps would otherwise add a sentence
  // per gap and the summary would grow with the data.
  if (spanning.length <= SPANS_NAMED) {
    for (const step of spanning) text += ` ${describeSpan(step)}`;
  } else {
    text +=
      ` A further ${spanning.length} comparisons each skip one or more years with no figures in this dataset; ` +
      'none of them is a year-on-year change, and none is counted above.';
  }

  const biggestFall = consecutive.filter((s) => s.change < 0).sort((a, b) => a.change - b.change)[0];
  if (biggestFall) {
    text +=
      ` The largest fall is in FY ${biggestFall.to.financialYear}, from ${describeFigure(biggestFall.from)} to ` +
      `${describeFigure(biggestFall.to)}` +
      (biggestFall.to.unitSuspect
        ? ', though that year carries a suspected unit problem and should be checked against the filing itself'
        : '') +
      '.';
  }

  const biggestRise = consecutive.filter((s) => s.change > 0).sort((a, b) => b.change - a.change)[0];
  if (biggestRise && consecutive.length > 2) {
    text += ` The largest rise is in FY ${biggestRise.to.financialYear}, reaching ${describeFigure(biggestRise.to)}.`;
  }

  return text;
}

function profitParagraph(years: ReadonlyArray<FinancialYearRow>): string | null {
  const withProfit = years.filter(
    (y) => y.effective !== null && y.effective.profit.lakh !== null,
  );
  if (withProfit.length === 0) return null;

  const losses = withProfit.filter((y) => y.effective!.profit.lakh! < 0);
  const latest = withProfit[withProfit.length - 1]!;

  let text: string;
  if (losses.length === 0) {
    text = `Profit is positive in every year reported, reaching ${formatSignedLakh(
      latest.effective!.profit.lakh,
    )} in FY ${latest.financialYear}.`;
  } else if (losses.length <= 4) {
    const years_ = losses.map((l) => `FY ${l.financialYear}`);
    text =
      `Profit is negative in ${years_.length === 1 ? years_[0] : list(years_)}` +
      ` (${losses.map((l) => formatSignedLakh(l.effective!.profit.lakh)).join(', ')})` +
      `, and positive in the ${withProfit.length - losses.length} other year${
        withProfit.length - losses.length === 1 ? '' : 's'
      } reported. ` +
      `The most recent figure is ${formatSignedLakh(latest.effective!.profit.lakh)} for FY ${latest.financialYear}.`;
  } else {
    // Enough loss years that naming each one would swamp the summary.
    const worst = [...losses].sort(
      (a, b) => a.effective!.profit.lakh! - b.effective!.profit.lakh!,
    )[0]!;
    text =
      `Profit is negative in ${losses.length} of the ${withProfit.length} years reported and positive in the other ` +
      `${withProfit.length - losses.length}. The largest loss is ${formatSignedLakh(
        worst.effective!.profit.lakh,
      )} in FY ${worst.financialYear}. ` +
      `The most recent figure is ${formatSignedLakh(latest.effective!.profit.lakh)} for FY ${latest.financialYear}.`;
  }

  if (latest.marginPct !== null) {
    text += ` That is a margin of ${latest.marginPct.toFixed(1)}% on revenue.`;
  }
  text +=
    ' The dataset labels this figure only as profit; it does not say whether it is before or after tax.';

  return text;
}

function structureParagraph(
  filings: ReadonlyArray<Filing>,
  years: ReadonlyArray<FinancialYearRow>,
): string | null {
  const sentences: string[] = [];

  // These are summarised, not listed. A dataset with hundreds of charges
  // would otherwise turn the one-minute read into a ledger.
  const allotments = filings.filter(
    (f): f is ShareAllotmentFiling => f.form === 'Share allotment',
  );
  if (allotments.length === 1) {
    const a = allotments[0]!;
    if (a.raisedInr !== null) {
      sentences.push(
        `${formatRupees(a.raisedInr)} was raised through a share allotment` +
          (a.filed.ok ? ` filed on ${formatIsoDate(a.filed.iso)}` : ''),
      );
    }
  } else if (allotments.length > 1) {
    const total = allotments.reduce((sum, a) => sum + (a.raisedInr ?? 0), 0);
    const latest = latestDated(allotments);
    sentences.push(
      `${formatRupees(total)} was raised across ${allotments.length} share allotments` +
        (latest ? `, the most recent filed on ${formatIsoDate(latest.filed.iso)}` : ''),
    );
  }

  const loansOut = filings.filter(
    (f): f is LoanFiling => f.form === 'Loan registered',
  );
  const repayments = filings.filter((f) => f.form === 'Loan repaid');
  if (loansOut.length === 1) {
    const l = loansOut[0]!;
    const repaid = repayments.some(
      (f) => f.form === 'Loan repaid' && f.lender === l.lender && f.amountInr === l.amountInr,
    );
    sentences.push(
      `a charge of ${formatRupees(l.amountInr)}${
        l.lender ? ` with ${shortName(l.lender)}` : ''
      } was registered${l.filed.ok ? ` on ${formatIsoDate(l.filed.iso)}` : ''}` +
        (repaid ? ' and a repayment is also on record' : ' with no repayment on record'),
    );
  } else if (loansOut.length > 1) {
    const total = loansOut.reduce((sum, l) => sum + (l.amountInr ?? 0), 0);
    sentences.push(
      `${loansOut.length} charges totalling ${formatRupees(total)} were registered, against ` +
        `${repayments.length} repayment${repayments.length === 1 ? '' : 's'} on record`,
    );
  }

  const withShareholders = years.filter((y) => y.shareholders !== null);
  if (withShareholders.length >= 2) {
    const first = withShareholders[0]!;
    const last = withShareholders[withShareholders.length - 1]!;
    if (first.shareholders !== last.shareholders) {
      sentences.push(
        `the shareholder count on record moves from ${first.shareholders} in FY ${first.financialYear} to ${last.shareholders} in FY ${last.financialYear}`,
      );
    }
  }

  const departures = filings.filter((f) => f.form === 'Director left');
  const arrivals = filings.filter((f) => f.form === 'Director joined');
  if (departures.length > 0 || arrivals.length > 0) {
    const parts: string[] = [];
    if (departures.length > 0) parts.push(`${departures.length} departure${departures.length === 1 ? '' : 's'}`);
    if (arrivals.length > 0) parts.push(`${arrivals.length} appointment${arrivals.length === 1 ? '' : 's'}`);
    sentences.push(`the board records ${parts.join(' and ')}`);
  }

  if (sentences.length === 0) return null;
  return `On funding and structure: ${joinSentences(sentences)}.`;
}

/* ------------------------------------------------------------------ */

function buildCaveats(
  years: ReadonlyArray<FinancialYearRow>,
  issues: ReadonlyArray<Issue>,
): string[] {
  const caveats: string[] = [];

  const gaps = years.filter((y) => y.status === 'no-filing').map((y) => y.financialYear);
  if (gaps.length === 1) {
    caveats.push(
      `FY ${gaps[0]} has no accounts in this dataset, so any comparison across it skips a year. ` +
        'This means no filing is present in the data supplied, not that none was made.',
    );
  } else if (gaps.length > 1) {
    const named = gaps.length <= 8 ? gaps.map((g) => `FY ${g}`).join(', ') : `${gaps.length} years`;
    caveats.push(
      `${named} have no accounts in this dataset, so comparisons across them skip a year. ` +
        'This means no filing is present in the data supplied, not that none was made.',
    );
  }

  const conflicted = years.filter((y) => y.status === 'conflicted').map((y) => y.financialYear);
  if (conflicted.length > 0) {
    caveats.push(
      `${
        conflicted.length <= 8
          ? conflicted.map((c) => 'FY ' + c).join(', ')
          : `${conflicted.length} years`
      } ${
        conflicted.length === 1 ? 'has' : 'have'
      } more than one set of accounts with no revision marker, so no figure is shown for ${
        conflicted.length === 1 ? 'that year' : 'those years'
      }.`,
    );
  }

  const revised = years.filter((y) => y.status === 'revised').map((y) => y.financialYear);
  if (revised.length > 0) {
    caveats.push(
      `The figures for ${
        revised.length <= 8 ? revised.map((r) => 'FY ' + r).join(', ') : `${revised.length} years`
      } come from a revised filing. The original figures are in the year-wise table.`,
    );
  }

  for (const issue of issues) {
    if (issue.code === 'UNIT_SUSPECT') {
      const fy = issue.suggestion?.financialYear;
      const overridden = years.find((y) => y.financialYear === fy)?.effective?.revenue.overridden;
      caveats.push(
        overridden
          ? `${issue.title}. The figures above use the alternative reading you switched on, which is a hypothesis — the filing itself still says ${
              years.find((y) => y.financialYear === fy)?.effective?.revenue.raw
            } ${years.find((y) => y.financialYear === fy)?.effective?.revenue.rawUnitLabel}.`
          : `${issue.title}. The figure is shown exactly as filed and has not been corrected.`,
      );
    }
    if (issue.code === 'SEQUENCE_ANOMALY') {
      caveats.push(`${issue.title}, which may be a mis-keyed date rather than a real sequence of events.`);
    }
  }

  return caveats;
}

/**
 * The latest record that actually carries a usable date.
 *
 * Records with an unreadable date sort to the end of the filing-date order,
 * so taking the last element of the list would name one of those as "the
 * most recent". A date that could not be read supports no claim about when
 * something happened, so those records are passed over and, if none is left,
 * the claim is dropped rather than hedged.
 */
function latestDated<T extends { filed: { ok: boolean } }>(
  records: ReadonlyArray<T>,
): (T & { filed: { ok: true; iso: string } }) | null {
  const dated = records.filter(
    (r): r is T & { filed: { ok: true; iso: string; time: number } } => r.filed.ok,
  );
  if (dated.length === 0) return null;
  return dated.reduce((best, r) => (r.filed.time > best.filed.time ? r : best));
}

function describeFigure(year: UsableYear): string {
  const base = formatLakh(year.revenue);
  if (year.effective?.revenue.overridden) return `${base} (hypothetical reading)`;
  if (year.unitSuspect) return `${base} as filed`;
  return base;
}

const NUMBER_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
];

/** Small numbers read better as words in a sentence; larger ones as digits. */
function numberWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

/**
 * Joins names into a phrase, naming at most `max` of them.
 *
 * A one-minute summary cannot list two hundred directors. Past the cap the
 * remainder is counted rather than enumerated, so the sentence length is
 * bounded no matter how large the dataset is.
 */
function list(items: ReadonlyArray<string>, max = 6): string {
  const named = items.slice(0, max).map(shortName);
  const rest = items.length - named.length;

  if (named.length === 0) return '';
  if (rest > 0) return `${named.join(', ')} and ${rest} other${rest === 1 ? '' : 's'}`;
  if (named.length === 1) return named[0]!;
  return `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
}

function joinSentences(items: ReadonlyArray<string>): string {
  if (items.length === 1) return items[0]!;
  return `${items.slice(0, -1).join('; ')}; and ${items[items.length - 1]}`;
}
