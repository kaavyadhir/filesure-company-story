import { parseFilingDate } from './parseDate';
import type { Filing, Issue, Money, Unit, UnitOverrides } from './types';
import { isUnit, makeMoney } from './units';

/**
 * Stage 1 — validation only.
 *
 * This stage answers one question per record: is it well formed? It does not
 * decide what records mean together; that is stage 2 (normalise.ts).
 *
 * Nothing is discarded quietly. A record that cannot be understood still
 * produces an Issue naming it, and a record that is only partly broken is
 * kept with the broken field set to null.
 */

/** Records beyond this are not processed, to keep a pathological file from hanging the tab. */
export const MAX_RECORDS = 20_000;
/** Strings longer than this are truncated for display only. */
export const MAX_STRING = 300;

export type ParseResult = {
  filings: Filing[];
  issues: Issue[];
  companyName: string | null;
  datasetNote: string | null;
  truncatedAt: number | null;
  /** Entries in the source `filings` array, before anything was processed. */
  sourceRecordCount: number;
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asString(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

function asFiniteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function clampString(v: string, max = MAX_STRING): string {
  return v.length > max ? `${v.slice(0, max)}…` : v;
}

function labelFor(id: string, index: number): string {
  return id || `record #${index + 1}`;
}

/** Turns an arbitrary leftover field into something displayable. */
function describeValue(v: unknown): string {
  if (v === null) return 'null';
  if (typeof v === 'string') return clampString(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return clampString(JSON.stringify(v));
  } catch {
    return '[unreadable]';
  }
}

const KNOWN_FORMS = new Set([
  'Accounts',
  'Annual return',
  'Incorporation',
  'Director joined',
  'Director left',
  'Loan registered',
  'Loan repaid',
  'Share allotment',
]);

const SHARED_KEYS = new Set(['id', 'form', 'filed', 'financial_year']);

export function parseFilings(input: unknown, overrides: UnitOverrides = {}): ParseResult {
  const issues: Issue[] = [];
  const filings: Filing[] = [];

  if (!isPlainObject(input)) {
    issues.push({
      code: 'ROOT_NOT_OBJECT',
      kind: 'finding',
      severity: 'high',
      confirmed: true,
      title: 'The file is not a filings document',
      detail:
        'The top level of the file should be an object containing a "filings" list. ' +
        `Found ${Array.isArray(input) ? 'an array' : typeof input} instead.`,
      resolution: 'Nothing could be read. The previous dataset is still shown.',
      affected: [],
    });
    return {
      filings,
      issues,
      companyName: null,
      datasetNote: null,
      truncatedAt: null,
      sourceRecordCount: 0,
    };
  }

  const companyName = asString(input.company);
  const datasetNote = asString(input.note);
  const rawFilings = input.filings;

  if (!Array.isArray(rawFilings)) {
    issues.push({
      code: 'FILINGS_NOT_ARRAY',
      kind: 'finding',
      severity: 'high',
      confirmed: true,
      title: '"filings" is missing or is not a list',
      detail: `Expected "filings" to be a list of records. Found ${
        rawFilings === undefined ? 'nothing' : typeof rawFilings
      }.`,
      resolution: 'No records could be read from this file.',
      affected: [],
    });
    return { filings, issues, companyName, datasetNote, truncatedAt: null, sourceRecordCount: 0 };
  }

  if (rawFilings.length === 0) {
    issues.push({
      code: 'FILINGS_EMPTY',
      kind: 'finding',
      severity: 'info',
      confirmed: true,
      title: 'The filings list is empty',
      detail: 'The file is valid but contains no filing records.',
      resolution: 'There is nothing to summarise.',
      affected: [],
    });
    return { filings, issues, companyName, datasetNote, truncatedAt: null, sourceRecordCount: 0 };
  }

  let truncatedAt: number | null = null;
  let list = rawFilings;
  if (rawFilings.length > MAX_RECORDS) {
    truncatedAt = MAX_RECORDS;
    list = rawFilings.slice(0, MAX_RECORDS);
    issues.push({
      code: 'INPUT_TRUNCATED',
      kind: 'finding',
      severity: 'medium',
      confirmed: true,
      title: 'Very large file — only part of it was read',
      detail: `The file contains ${rawFilings.length.toLocaleString(
        'en-IN',
      )} records. This dashboard processes the first ${MAX_RECORDS.toLocaleString('en-IN')}.`,
      resolution: 'Records beyond the limit were not read. No figures below include them.',
      affected: [],
    });
  }

  list.forEach((record, index) => {
    const parsed = parseRecord(record, index, overrides, issues);
    if (parsed) filings.push(parsed);
  });

  return {
    filings,
    issues,
    companyName,
    datasetNote,
    truncatedAt,
    sourceRecordCount: rawFilings.length,
  };
}

function parseRecord(
  record: unknown,
  index: number,
  overrides: UnitOverrides,
  issues: Issue[],
): Filing | null {
  if (!isPlainObject(record)) {
    issues.push({
      code: 'RECORD_NOT_OBJECT',
      kind: 'finding',
      severity: 'medium',
      confirmed: true,
      title: `Record #${index + 1} is not a filing`,
      detail: `Expected an object. Found ${Array.isArray(record) ? 'an array' : typeof record}.`,
      resolution: 'This entry was skipped. Every other record was read normally.',
      affected: [`record #${index + 1}`],
    });
    return null;
  }

  const idRaw = asString(record.id);
  const id = idRaw ?? '';
  const label = labelFor(id, index);
  const rowKey = `${id || 'unidentified'}@${index}`;

  if (idRaw === null) {
    issues.push({
      code: 'MISSING_FIELD',
      kind: 'finding',
      severity: 'low',
      confirmed: true,
      title: `Record #${index + 1} has no id`,
      detail: 'The record does not carry an "id" field, so it cannot be referred to by number.',
      resolution: 'The record was kept and is listed by its position in the file.',
      affected: [label],
    });
  }

  const formRaw = asString(record.form);
  if (formRaw === null || formRaw.trim() === '') {
    issues.push({
      code: 'MISSING_FIELD',
      kind: 'finding',
      severity: 'medium',
      confirmed: true,
      title: `${label} has no form type`,
      detail: 'The record does not say what kind of filing it is.',
      resolution: 'This entry was skipped because it cannot be placed in the story.',
      affected: [label],
    });
    return null;
  }

  const filed = parseFilingDate(record.filed);
  if (!filed.ok) {
    issues.push({
      code: 'INVALID_DATE',
      kind: 'finding',
      severity: 'high',
      confirmed: true,
      title: `${label} has an unusable filing date`,
      detail: filed.reason,
      resolution:
        'The record is listed in the data-quality panel but is left out of the timeline and of any date ordering.',
      affected: [label],
    });
  } else if (filed.reformatted) {
    issues.push({
      code: 'DATE_FORMAT_NORMALISED',
      kind: 'finding',
      severity: 'low',
      confirmed: true,
      title: `${label} uses a different date format`,
      detail: `The date is written as "${filed.original}" (day/month/year) while the rest of the file uses ${'YYYY-MM-DD'}. Both describe ${filed.iso}.`,
      resolution: 'Read as day/month/year and shown in the standard format. The source file is unchanged.',
      affected: [label],
    });
  }

  const base = { id, rowKey, sourceIndex: index, filed };
  const fyRaw = record.financial_year;
  const fy = asString(fyRaw);

  switch (formRaw) {
    case 'Accounts': {
      if (fy === null) {
        issues.push({
          code: 'MISSING_FIELD',
          kind: 'finding',
          severity: 'medium',
          confirmed: true,
          title: `${label} is an Accounts filing with no financial year`,
          detail: 'Accounts figures cannot be placed on a chart without knowing which period they cover.',
          resolution: 'The record is listed in the data-quality panel and left off the financial chart.',
          affected: [label],
        });
        return null;
      }

      const unitRaw = record.unit;
      if (!isUnit(unitRaw)) {
        issues.push({
          code: 'UNKNOWN_UNIT',
          kind: 'finding',
          severity: 'high',
          confirmed: true,
          title: `${label} uses an unrecognised unit`,
          detail: `The unit is given as ${
            typeof unitRaw === 'string' ? `"${clampString(unitRaw, 40)}"` : 'nothing at all'
          }. Known units are rupees, lakhs and crores.`,
          resolution:
            'The figures are shown exactly as filed but are not converted or charted, because the scale is unknown. They are not treated as zero.',
          affected: [label, fy],
        });
      }

      checkNumeric(record.revenue, 'revenue', label, issues);
      checkNumeric(record.profit, 'profit', label, issues);

      const override: Unit | undefined = overrides[fy];
      const revenue: Money = makeMoney(record.revenue, unitRaw, override);
      const profit: Money = makeMoney(record.profit, unitRaw, override);
      const note = asString(record.note);

      return {
        ...base,
        form: 'Accounts',
        kind: 'periodic',
        financialYear: fy,
        revenue,
        profit,
        revised: isRevisionMarker(note),
        note,
      };
    }

    case 'Annual return': {
      if (fy === null) {
        issues.push({
          code: 'MISSING_FIELD',
          kind: 'finding',
          severity: 'low',
          confirmed: true,
          title: `${label} is an Annual return with no financial year`,
          detail: 'The record does not say which year it reports on.',
          resolution: 'Kept in the timeline by its filing date, but not matched to a financial year.',
          affected: [label],
        });
        return null;
      }
      const shareholders = asFiniteNumber(record.shareholders);
      if (record.shareholders !== undefined && shareholders === null) {
        checkNumeric(record.shareholders, 'shareholders', label, issues);
      }
      return {
        ...base,
        form: 'Annual return',
        kind: 'periodic',
        financialYear: fy,
        shareholders,
      };
    }

    case 'Incorporation': {
      const directors = Array.isArray(record.directors)
        ? record.directors.filter((d): d is string => typeof d === 'string').map((d) => d.trim())
        : [];
      return {
        ...base,
        form: 'Incorporation',
        kind: 'event',
        financialYear: null,
        directors,
        capitalInr: asFiniteNumber(record.capital_inr),
      };
    }

    case 'Director joined':
    case 'Director left': {
      const name = asString(record.name);
      if (name === null) {
        issues.push({
          code: 'MISSING_FIELD',
          kind: 'finding',
          severity: 'low',
          confirmed: true,
          title: `${label} does not name a director`,
          detail: 'A director change was filed but no name is recorded.',
          resolution: 'Shown on the timeline without a name. The director list is left unchanged.',
          affected: [label],
        });
      }
      return {
        ...base,
        form: formRaw,
        kind: 'event',
        financialYear: null,
        name: name?.trim() ?? '',
      };
    }

    case 'Loan registered':
    case 'Loan repaid': {
      return {
        ...base,
        form: formRaw,
        kind: 'event',
        financialYear: null,
        lender: asString(record.lender)?.trim() ?? '',
        amountInr: asFiniteNumber(record.amount_inr),
      };
    }

    case 'Share allotment': {
      return {
        ...base,
        form: 'Share allotment',
        kind: 'event',
        financialYear: null,
        shares: asFiniteNumber(record.shares),
        raisedInr: asFiniteNumber(record.raised_inr),
      };
    }

    default: {
      issues.push({
        code: 'UNKNOWN_FORM',
        kind: 'finding',
        severity: 'low',
        confirmed: true,
        title: `${label} is a filing type this dashboard does not know`,
        detail: `The form is "${clampString(formRaw, 60)}". It is not one of the ${KNOWN_FORMS.size} types with a dedicated layout.`,
        resolution:
          'Shown on the timeline with its fields listed, so nothing is lost. It is not used in any calculation.',
        affected: [label],
      });

      const details = Object.entries(record)
        .filter(([k]) => !SHARED_KEYS.has(k))
        .map(([k, v]) => ({ label: k.replace(/_/g, ' '), value: describeValue(v) }));

      return {
        ...base,
        form: 'Other',
        kind: 'event',
        financialYear: fy,
        declaredForm: clampString(formRaw, 60),
        details,
      };
    }
  }
}

/** Recognises an explicit revision marker. Case and spacing are ignored. */
export function isRevisionMarker(note: string | null): boolean {
  if (!note) return false;
  return /\brevis(ed|ion)\b|\bamend(ed|ment)\b|\bcorrected\b/i.test(note.trim());
}

/**
 * Flags a value that looks numeric but is not. Numbers written as strings
 * are reported rather than coerced, because silently reading "214.7" as a
 * number hides a real problem with the source file.
 */
function checkNumeric(value: unknown, field: string, label: string, issues: Issue[]): void {
  if (value === undefined) {
    issues.push({
      code: 'MISSING_FIELD',
      kind: 'finding',
      severity: 'medium',
      confirmed: true,
      title: `${label} has no ${field}`,
      detail: `The record does not contain a ${field} figure.`,
      resolution: `Shown as "not reported". It is not treated as zero.`,
      affected: [label],
    });
    return;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return;

  const looksNumeric = typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value));
  issues.push({
    code: 'WRONG_TYPE',
    kind: 'finding',
    severity: 'high',
    confirmed: true,
    title: `${label} has a ${field} that is not a number`,
    detail: looksNumeric
      ? `The ${field} is the text "${clampString(String(value), 40)}" rather than a number.`
      : `The ${field} is ${value === null ? 'null' : typeof value}, which cannot be used as a figure.`,
    resolution: looksNumeric
      ? 'Not converted automatically, because a number stored as text usually points to a problem upstream. Shown as "not reported".'
      : 'Shown as "not reported". It is not treated as zero.',
    affected: [label],
  });
}
