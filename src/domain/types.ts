/**
 * Domain types for the filings pipeline.
 *
 * Two deliberate choices run through this file:
 *
 * 1. `Filing` is a discriminated union on `form`. Event records carry
 *    `financialYear: null` in the type itself, so reading a financial year
 *    off an event record is a compile error rather than a runtime crash.
 *
 * 2. No figure is ever stored only in its normalised form. Every money value
 *    keeps `raw` and `rawUnit` alongside `lakh`, so the UI can always show
 *    what the filing actually said.
 */

export type Unit = 'rupees' | 'lakhs' | 'crores';

/** A date that parsed cleanly, or an explanation of why it did not. */
export type ParsedDate =
  | {
      ok: true;
      /** Canonical YYYY-MM-DD. */
      iso: string;
      /** Milliseconds since epoch, UTC midnight. Used for sorting. */
      time: number;
      /** Exactly what the source file contained. */
      original: string;
      /** True when the source used a non-ISO format that we reformatted. */
      reformatted: boolean;
    }
  | {
      ok: false;
      original: string;
      reason: string;
    };

/**
 * A money figure. `lakh` is null when the value could not be normalised
 * (unrecognised unit, or a non-numeric value in the source). Null means
 * "not known" and must never be rendered or summed as zero.
 */
export type Money = {
  raw: number | null;
  rawUnit: Unit | null;
  /** Declared unit exactly as written in the source, even if unrecognised. */
  rawUnitLabel: string | null;
  lakh: number | null;
  /** True when a user-selected unit interpretation produced `lakh`. */
  overridden: boolean;
  /** The unit used to compute `lakh` when overridden. */
  overrideUnit?: Unit;
};

type FilingBase = {
  /** The `id` from the source. Not guaranteed unique — see `rowKey`. */
  id: string;
  /** Unique within a parse run. Safe as a React key and as a map key. */
  rowKey: string;
  /** Position in the source array. Used only as a sort tie-breaker. */
  sourceIndex: number;
  filed: ParsedDate;
};

export type AccountsFiling = FilingBase & {
  form: 'Accounts';
  kind: 'periodic';
  financialYear: string;
  revenue: Money;
  profit: Money;
  /** True when the record carries an explicit revision marker. */
  revised: boolean;
  note: string | null;
};

export type AnnualReturnFiling = FilingBase & {
  form: 'Annual return';
  kind: 'periodic';
  financialYear: string;
  shareholders: number | null;
};

export type IncorporationFiling = FilingBase & {
  form: 'Incorporation';
  kind: 'event';
  financialYear: null;
  directors: string[];
  capitalInr: number | null;
};

export type DirectorChangeFiling = FilingBase & {
  form: 'Director joined' | 'Director left';
  kind: 'event';
  financialYear: null;
  name: string;
};

export type LoanFiling = FilingBase & {
  form: 'Loan registered' | 'Loan repaid';
  kind: 'event';
  financialYear: null;
  lender: string;
  amountInr: number | null;
};

export type ShareAllotmentFiling = FilingBase & {
  form: 'Share allotment';
  kind: 'event';
  financialYear: null;
  shares: number | null;
  raisedInr: number | null;
};

/**
 * Any form the pipeline does not have a specific shape for. Kept and shown
 * rather than discarded, so an unfamiliar filing type degrades to a dated
 * entry with its fields listed instead of vanishing.
 */
export type OtherFiling = FilingBase & {
  form: 'Other';
  kind: 'event';
  financialYear: string | null;
  declaredForm: string;
  details: ReadonlyArray<{ label: string; value: string }>;
};

export type Filing =
  | AccountsFiling
  | AnnualReturnFiling
  | IncorporationFiling
  | DirectorChangeFiling
  | LoanFiling
  | ShareAllotmentFiling
  | OtherFiling;

export type PeriodicFiling = AccountsFiling | AnnualReturnFiling;

/* ------------------------------------------------------------------ */
/* Issues                                                              */
/* ------------------------------------------------------------------ */

export type IssueCode =
  | 'INVALID_JSON'
  | 'ROOT_NOT_OBJECT'
  | 'FILINGS_NOT_ARRAY'
  | 'FILINGS_EMPTY'
  | 'RECORD_NOT_OBJECT'
  | 'MISSING_FIELD'
  | 'WRONG_TYPE'
  | 'UNKNOWN_FORM'
  | 'UNKNOWN_UNIT'
  | 'DATE_FORMAT_NORMALISED'
  | 'INVALID_DATE'
  | 'DUPLICATE_RECORD'
  | 'DUPLICATE_ID'
  | 'AMENDED_FILING'
  | 'CONFLICTING_ACCOUNTS'
  | 'MISSING_YEAR'
  | 'SEQUENCE_ANOMALY'
  | 'UNIT_SUSPECT'
  | 'FILING_LAG_OUTLIER'
  | 'INPUT_TRUNCATED'
  | 'UNITS_NORMALISED'
  | 'ORDER_NORMALISED';

export type Severity = 'high' | 'medium' | 'low' | 'info';

/**
 * 'finding' is something wrong with the data. 'transformation' is something
 * this application did to make the data comparable. Both are disclosed, but
 * they are counted and presented separately: converting crores to lakhs is
 * not a defect in the filing, and listing it among defects would make the
 * real problems harder to see.
 */
export type IssueKind = 'finding' | 'transformation';

export type Issue = {
  code: IssueCode;
  kind: IssueKind;
  severity: Severity;
  /**
   * True when the problem is provable from the data alone.
   * False when it is an inference that a reader could reasonably reject.
   */
  confirmed: boolean;
  /** Short heading, plain English. */
  title: string;
  /** What is wrong, in language a business owner can follow. */
  detail: string;
  /** What this application did about it. Never "fixed silently". */
  resolution: string;
  /** Record ids, financial years, or both. */
  affected: ReadonlyArray<string>;
  /**
   * A machine-readable alternative the reader may opt into. Present only on
   * UNIT_SUSPECT. The interface reads this rather than parsing `detail`.
   */
  suggestion?: { financialYear: string; unit: Unit };
};

/* ------------------------------------------------------------------ */
/* Derived view models                                                 */
/* ------------------------------------------------------------------ */

export type YearStatus =
  /** Exactly one usable Accounts record. */
  | 'reported'
  /** A record explicitly marked as a revision supersedes an earlier one. */
  | 'revised'
  /** Two or more differing records, none marked as a revision. Unresolved. */
  | 'conflicted'
  /** No Accounts record present in the supplied dataset. */
  | 'no-filing';

export type FinancialYearRow = {
  /** e.g. "2018-19". Opaque label; sorting uses `startYear`. */
  financialYear: string;
  /** Null when the label does not follow the YYYY-YY pattern. */
  startYear: number | null;
  status: YearStatus;
  /** The record whose figures are shown. Null for gaps and conflicts. */
  effective: AccountsFiling | null;
  /** Earlier records for this year that the effective one replaced. */
  superseded: ReadonlyArray<AccountsFiling>;
  /** All candidates when `status` is 'conflicted'. Empty otherwise. */
  conflicting: ReadonlyArray<AccountsFiling>;
  /** Profit divided by revenue, as a percentage. Null unless both are known. */
  marginPct: number | null;
  /** Shareholder count from an Annual return for this year, if any. */
  shareholders: number | null;
  annualReturn: AnnualReturnFiling | null;
  /** True when the year has a UNIT_SUSPECT issue against it. */
  unitSuspect: boolean;
};

export type TimelineEntry = {
  rowKey: string;
  /** Calendar year the filing was submitted in. Null if the date is unusable. */
  filedYear: number | null;
  filing: Filing;
  /** One-line description generated from the record's own fields. */
  summary: string;
  /** The reporting period this filing covers, when it has one. */
  coversFinancialYear: string | null;
  /** Issue codes attached to this specific record. */
  issueCodes: ReadonlyArray<IssueCode>;
};

export type StoryParagraph = {
  id: string;
  text: string;
};

export type Story = {
  paragraphs: ReadonlyArray<StoryParagraph>;
  caveats: ReadonlyArray<string>;
};

export type CompanyOverview = {
  name: string | null;
  datasetNote: string | null;
  incorporatedOn: string | null;
  foundingDirectors: ReadonlyArray<string>;
  /**
   * The board as at the most recent director change on record. Filings do
   * not establish the present-day board, so this is never called "current"
   * in the interface.
   */
  currentDirectors: ReadonlyArray<string>;
  /** Filing date of the most recent director change, or of incorporation. */
  lastBoardChangeOn: string | null;
  incorporationCapitalInr: number | null;
  latestShareholders: { count: number; financialYear: string } | null;
  firstFinancialYear: string | null;
  latestFinancialYear: string | null;
  latestFilingDate: string | null;
  /** Unique filings after identical duplicates were collapsed. */
  totalRecords: number;
  /** Entries in the source file's `filings` array, before any processing. */
  sourceRecordCount: number;
  /** Entries that produced a usable filing in stage 1. */
  parsedRecordCount: number;
  /** Identical records collapsed during deduplication. */
  duplicatesRemoved: number;
  /** Entries that could not be read at all and were left out. */
  unreadableRecords: number;
};

export type PipelineResult = {
  overview: CompanyOverview;
  years: ReadonlyArray<FinancialYearRow>;
  timeline: ReadonlyArray<TimelineEntry>;
  story: Story;
  issues: ReadonlyArray<Issue>;
  filings: ReadonlyArray<Filing>;
  /** True when the input produced nothing usable at all. */
  empty: boolean;
};

/** Unit reinterpretations chosen by the user, keyed by financial year. */
export type UnitOverrides = Readonly<Record<string, Unit>>;
