import { buildFinancials } from './buildFinancials';
import { buildStory } from './buildStory';
import { buildDirectorRoster, buildTimeline } from './buildTimeline';
import { compareFy } from './financialYear';
import { normalise } from './normalise';
import { parseFilings } from './parseFilings';
import type { CompanyOverview, Issue, PipelineResult, Severity, UnitOverrides } from './types';

/**
 * The single entry point. Raw input in, view model out.
 *
 * The function is pure: it reads the input and returns new objects. It never
 * writes to what it is given, so the originally loaded JSON stays exactly as
 * it was however many times the pipeline runs.
 */

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3 };

export function runPipeline(input: unknown, overrides: UnitOverrides = {}): PipelineResult {
  const parsed = parseFilings(input, overrides);
  const normalised = normalise(parsed.filings);
  const financials = buildFinancials(normalised.filings, overrides);

  const issues = sortIssues([...parsed.issues, ...normalised.issues, ...financials.issues]);

  const timeline = buildTimeline(normalised.filings, issues);
  const story = buildStory(normalised.filings, financials.years, issues);
  const overview = buildOverview(parsed, normalised.filings, financials.years);

  return {
    overview,
    years: financials.years,
    timeline,
    story,
    issues,
    filings: normalised.filings,
    empty: normalised.filings.length === 0,
  };
}

/** High severity first; confirmed before suspected at the same level. */
export function sortIssues(issues: ReadonlyArray<Issue>): Issue[] {
  return [...issues].sort((a, b) => {
    const s = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (s !== 0) return s;
    if (a.confirmed !== b.confirmed) return a.confirmed ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}

function buildOverview(
  parsed: ReturnType<typeof parseFilings>,
  filings: PipelineResult['filings'],
  years: PipelineResult['years'],
): CompanyOverview {
  const roster = buildDirectorRoster(filings);
  const incorporation = filings.find((f) => f.form === 'Incorporation');

  const reported = years.filter((y) => y.status !== 'no-filing');
  const withShareholders = years
    .filter((y) => y.shareholders !== null)
    .sort((a, b) => compareFy(a.financialYear, b.financialYear));
  const latestShareholders = withShareholders[withShareholders.length - 1];

  const datedFilings = filings.filter((f) => f.filed.ok);
  const latestFiling = datedFilings[datedFilings.length - 1];

  const boardChanges = datedFilings.filter(
    (f) => f.form === 'Director joined' || f.form === 'Director left' || f.form === 'Incorporation',
  );
  const lastBoardChange = boardChanges[boardChanges.length - 1];

  return {
    name: parsed.companyName,
    datasetNote: parsed.datasetNote,
    incorporatedOn: incorporation?.filed.ok ? incorporation.filed.iso : null,
    foundingDirectors: roster.founding,
    currentDirectors: roster.current,
    lastBoardChangeOn: lastBoardChange?.filed.ok ? lastBoardChange.filed.iso : null,
    incorporationCapitalInr:
      incorporation?.form === 'Incorporation' ? incorporation.capitalInr : null,
    latestShareholders: latestShareholders
      ? { count: latestShareholders.shareholders!, financialYear: latestShareholders.financialYear }
      : null,
    firstFinancialYear: reported[0]?.financialYear ?? null,
    latestFinancialYear: reported[reported.length - 1]?.financialYear ?? null,
    latestFilingDate: latestFiling?.filed.ok ? latestFiling.filed.iso : null,
    totalRecords: filings.length,
    sourceRecordCount: parsed.sourceRecordCount,
    parsedRecordCount: parsed.filings.length,
    duplicatesRemoved: Math.max(0, parsed.filings.length - filings.length),
    unreadableRecords: Math.max(0, parsed.sourceRecordCount - parsed.filings.length),
  };
}

/**
 * Parses text into JSON and runs the pipeline, turning a syntax error into
 * an issue rather than an exception.
 */
export function runPipelineOnText(
  text: string,
  overrides: UnitOverrides = {},
): PipelineResult | { parseError: Issue } {
  const trimmed = text.trim();
  if (trimmed === '') {
    return {
      parseError: {
        code: 'INVALID_JSON',
        kind: 'finding',
        severity: 'high',
        confirmed: true,
        title: 'Nothing to read',
        detail: 'The text provided is empty.',
        resolution: 'Paste a filings JSON document, or choose a file.',
        affected: [],
      },
    };
  }

  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch (error) {
    return {
      parseError: {
        code: 'INVALID_JSON',
        kind: 'finding',
        severity: 'high',
        confirmed: true,
        title: 'This is not valid JSON',
        detail: error instanceof Error ? error.message : 'The text could not be parsed as JSON.',
        resolution: 'The dataset currently loaded has been kept. Correct the text and try again.',
        affected: [],
      },
    };
  }

  return runPipeline(data, overrides);
}
