import { describe, expect, it } from 'vitest';
import { runPipeline, runPipelineOnText } from '../domain/pipeline';
import { CLEAN_DATASET, accounts, annualReturn, dataset, incorporation, loan } from './fixtures';
import type { Issue, IssueCode } from '../domain/types';

function codes(issues: ReadonlyArray<Issue>): IssueCode[] {
  return issues.map((i) => i.code);
}

function year(result: ReturnType<typeof runPipeline>, fy: string) {
  const row = result.years.find((y) => y.financialYear === fy);
  if (!row) throw new Error(`no row for ${fy}`);
  return row;
}

describe('a clean dataset', () => {
  it('raises no high-severity issues', () => {
    const result = runPipeline(CLEAN_DATASET);
    expect(result.issues.filter((i) => i.severity === 'high')).toHaveLength(0);
  });

  it('reports every year', () => {
    const result = runPipeline(CLEAN_DATASET);
    expect(result.years.map((y) => y.status)).toEqual(['reported', 'reported', 'reported']);
  });
});

describe('conflicting accounts with no revision marker', () => {
  const data = dataset([
    accounts('C1', '2022-10-01', '2021-22', 400, 30),
    accounts('C2', '2022-12-01', '2021-22', 410, 28),
  ]);

  it('does not pick the later filing', () => {
    const row = year(runPipeline(data), '2021-22');
    expect(row.status).toBe('conflicted');
    expect(row.effective).toBeNull();
  });

  it('keeps every conflicting version for inspection', () => {
    const row = year(runPipeline(data), '2021-22');
    expect(row.conflicting.map((c) => c.id).sort()).toEqual(['C1', 'C2']);
  });

  it('raises a conflict issue, not an amendment issue', () => {
    const result = runPipeline(data);
    expect(codes(result.issues)).toContain('CONFLICTING_ACCOUNTS');
    expect(codes(result.issues)).not.toContain('AMENDED_FILING');
  });

  it('shows no figure for the year rather than a guess', () => {
    const row = year(runPipeline(data), '2021-22');
    expect(row.marginPct).toBeNull();
  });

  it('says in the resolution that recency was not treated as authority', () => {
    const issue = runPipeline(data).issues.find((i) => i.code === 'CONFLICTING_ACCOUNTS');
    expect(issue?.resolution).toMatch(/not assumed to be correct/i);
  });
});

describe('an explicitly revised filing', () => {
  const data = dataset([
    accounts('R1', '2022-10-01', '2021-22', 400, 30),
    accounts('R2', '2022-12-01', '2021-22', 410, 28, 'lakhs', 'Revised'),
  ]);

  it('lets the marked revision supersede the earlier filing', () => {
    const row = year(runPipeline(data), '2021-22');
    expect(row.status).toBe('revised');
    expect(row.effective?.id).toBe('R2');
    expect(row.effective?.revenue.lakh).toBeCloseTo(410, 6);
  });

  it('keeps the superseded filing visible', () => {
    const row = year(runPipeline(data), '2021-22');
    expect(row.superseded.map((s) => s.id)).toEqual(['R1']);
  });

  it('never averages the two', () => {
    const row = year(runPipeline(data), '2021-22');
    expect(row.effective?.revenue.lakh).not.toBeCloseTo(405, 1);
  });

  it('recognises other revision wordings', () => {
    for (const note of ['revised', 'REVISED', 'Amended', 'amendment', 'Corrected figures']) {
      const d = dataset([
        accounts('X1', '2022-10-01', '2021-22', 400, 30),
        accounts('X2', '2022-12-01', '2021-22', 410, 28, 'lakhs', note),
      ]);
      expect(year(runPipeline(d), '2021-22').status).toBe('revised');
    }
  });

  it('does not treat an unrelated note as a revision marker', () => {
    const d = dataset([
      accounts('Y1', '2022-10-01', '2021-22', 400, 30),
      accounts('Y2', '2022-12-01', '2021-22', 410, 28, 'lakhs', 'Filed by agent'),
    ]);
    expect(year(runPipeline(d), '2021-22').status).toBe('conflicted');
  });
});

describe('exact duplicates', () => {
  it('collapses records that differ only by date format', () => {
    const data = dataset([
      accounts('D1', '29/10/2019', '2018-19', 214.7, 18.2),
      accounts('D1', '2019-10-29', '2018-19', 214.7, 18.2),
    ]);
    const result = runPipeline(data);
    expect(result.filings.filter((f) => f.id === 'D1')).toHaveLength(1);
    expect(codes(result.issues)).toContain('DUPLICATE_RECORD');
  });

  it('does not collapse records that share an id but differ in substance', () => {
    const data = dataset([
      accounts('D2', '2022-10-01', '2021-22', 400, 30),
      accounts('D2', '2022-12-01', '2021-22', 410, 28),
    ]);
    const result = runPipeline(data);
    expect(result.filings.filter((f) => f.id === 'D2')).toHaveLength(2);
    expect(codes(result.issues)).toContain('DUPLICATE_ID');
  });

  it('gives every record a unique key even when ids repeat', () => {
    const data = dataset([
      accounts('D3', '2022-10-01', '2021-22', 400, 30),
      accounts('D3', '2022-12-01', '2021-22', 410, 28),
    ]);
    const keys = runPipeline(data).filings.map((f) => f.rowKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('missing years', () => {
  const data = dataset([
    accounts('M1', '2019-10-20', '2018-19', 100, 10),
    accounts('M2', '2022-10-20', '2021-22', 200, 20),
  ]);

  it('fills the gap with explicit no-filing rows', () => {
    const result = runPipeline(data);
    expect(result.years.map((y) => y.financialYear)).toEqual([
      '2018-19',
      '2019-20',
      '2020-21',
      '2021-22',
    ]);
    expect(year(result, '2019-20').status).toBe('no-filing');
    expect(year(result, '2020-21').status).toBe('no-filing');
  });

  it('uses null for a missing figure and never zero', () => {
    const row = year(runPipeline(data), '2020-21');
    expect(row.effective).toBeNull();
    expect(row.marginPct).toBeNull();
    expect(row.marginPct).not.toBe(0);
  });

  it('says the dataset lacks a filing rather than that none was made', () => {
    const issue = runPipeline(data).issues.find((i) => i.code === 'MISSING_YEAR');
    expect(issue?.detail).toMatch(/does not establish whether one was made/i);
    expect(issue?.detail).not.toMatch(/failed to file/i);
  });

  it('mentions the gap in the story caveats', () => {
    const story = runPipeline(data).story;
    expect(story.caveats.join(' ')).toMatch(/no accounts in this dataset/i);
  });
});

describe('negative profit', () => {
  const data = dataset([
    accounts('N1', '2017-10-20', '2016-17', 1_840_000, -310_000, 'rupees'),
    accounts('N2', '2018-10-20', '2017-18', 96.4, 4.1),
    accounts('N3', '2019-10-20', '2018-19', 198.3, -22.6),
  ]);

  it('keeps the sign through unit conversion', () => {
    const row = year(runPipeline(data), '2016-17');
    expect(row.effective?.profit.lakh).toBeCloseTo(-3.1, 6);
  });

  it('produces a negative margin rather than dropping the year', () => {
    const row = year(runPipeline(data), '2016-17');
    expect(row.marginPct).toBeLessThan(0);
    expect(row.marginPct).toBeCloseTo(-16.85, 1);
  });

  it('never confuses a loss with a missing value', () => {
    const row = year(runPipeline(data), '2018-19');
    expect(row.effective?.profit.lakh).toBeCloseTo(-22.6, 6);
    expect(row.effective?.profit.lakh).not.toBeNull();
  });

  it('names the loss years in the story', () => {
    const text = runPipeline(data)
      .story.paragraphs.map((p) => p.text)
      .join(' ');
    expect(text).toMatch(/2016-17/);
    expect(text).toMatch(/negative/i);
  });

  it('calls the figure profit without claiming it is after tax', () => {
    const text = runPipeline(data)
      .story.paragraphs.map((p) => p.text)
      .join(' ');
    expect(text).toMatch(/does not say whether it is before or after tax/i);
    expect(text).not.toMatch(/profit after tax|PAT\b/);
  });
});

describe('suspected unit problems', () => {
  // A hundredfold dip between two neighbours, in a company that is not the
  // supplied one — the rule must be about the shape of the series.
  const data = dataset([
    accounts('U1', '2021-10-20', '2020-21', 500, 40),
    accounts('U2', '2022-10-20', '2021-22', 7.2, 0.6),
    accounts('U3', '2023-10-20', '2022-23', 900, 80),
  ]);

  it('flags the year as suspected, not confirmed', () => {
    const issue = runPipeline(data).issues.find((i) => i.code === 'UNIT_SUSPECT');
    expect(issue).toBeDefined();
    expect(issue?.confirmed).toBe(false);
  });

  it('shows the figure exactly as filed by default', () => {
    const row = year(runPipeline(data), '2021-22');
    expect(row.effective?.revenue.lakh).toBeCloseTo(7.2, 6);
    expect(row.effective?.revenue.overridden).toBe(false);
    expect(row.unitSuspect).toBe(true);
  });

  it('applies an override only to the chosen year', () => {
    const result = runPipeline(data, { '2021-22': 'crores' });
    expect(year(result, '2021-22').effective?.revenue.lakh).toBeCloseTo(720, 6);
    expect(year(result, '2020-21').effective?.revenue.lakh).toBeCloseTo(500, 6);
    expect(year(result, '2022-23').effective?.revenue.lakh).toBeCloseTo(900, 6);
  });

  it('keeps the filed value visible under an override', () => {
    const row = year(runPipeline(data, { '2021-22': 'crores' }), '2021-22');
    expect(row.effective?.revenue.raw).toBe(7.2);
    expect(row.effective?.revenue.rawUnit).toBe('lakhs');
    expect(row.effective?.revenue.overridden).toBe(true);
  });

  it('leaves the margin unchanged, which is why the margin is not evidence', () => {
    const asFiled = year(runPipeline(data), '2021-22').marginPct;
    const overridden = year(runPipeline(data, { '2021-22': 'crores' }), '2021-22').marginPct;
    expect(asFiled).toBeCloseTo(overridden!, 9);
  });

  it('keeps warning after the override is applied, so the label and the control stay', () => {
    // Detection must run on the filed figures. If it ran on the displayed
    // ones, switching the alternative reading on would erase its own
    // warning and leave no way to switch it back off.
    const on = runPipeline(data, { '2021-22': 'crores' });
    const issue = on.issues.find((i) => i.code === 'UNIT_SUSPECT');
    expect(issue).toBeDefined();
    expect(issue?.suggestion).toEqual({ financialYear: '2021-22', unit: 'crores' });
    expect(year(on, '2021-22').unitSuspect).toBe(true);
    expect(issue?.resolution).toMatch(/you have chosen to read this year as crores/i);
  });

  it('carries a machine-readable suggestion rather than only prose', () => {
    const issue = runPipeline(data).issues.find((i) => i.code === 'UNIT_SUSPECT');
    expect(issue?.suggestion).toEqual({ financialYear: '2021-22', unit: 'crores' });
  });

  it('does not flag a steadily growing series', () => {
    const clean = dataset([
      accounts('P1', '2021-10-20', '2020-21', 100, 10),
      accounts('P2', '2022-10-20', '2021-22', 150, 15),
      accounts('P3', '2023-10-20', '2022-23', 220, 22),
    ]);
    expect(codes(runPipeline(clean).issues)).not.toContain('UNIT_SUSPECT');
  });

  it('does not flag an ordinary bad year', () => {
    const dip = dataset([
      accounts('Q1', '2021-10-20', '2020-21', 200, 10),
      accounts('Q2', '2022-10-20', '2021-22', 120, -5),
      accounts('Q3', '2023-10-20', '2022-23', 260, 22),
    ]);
    expect(codes(runPipeline(dip).issues)).not.toContain('UNIT_SUSPECT');
  });
});

describe('apparent chronological inconsistency', () => {
  const data = dataset([
    loan('L1', 'Loan registered', '2020-01-20', 'Sample Bank', 12_000_000),
    loan('L2', 'Loan repaid', '2019-06-30', 'Sample Bank', 12_000_000),
  ]);

  it('reports it as suspected rather than proven', () => {
    const issue = runPipeline(data).issues.find((i) => i.code === 'SEQUENCE_ANOMALY');
    expect(issue).toBeDefined();
    expect(issue?.confirmed).toBe(false);
  });

  it('describes it as apparent and offers alternative explanations', () => {
    const issue = runPipeline(data).issues.find((i) => i.code === 'SEQUENCE_ANOMALY');
    expect(issue?.title).toMatch(/appears to be/i);
    expect(issue?.resolution).toMatch(/mis-keyed date|two separate facilities/i);
  });

  it('changes neither date', () => {
    const result = runPipeline(data);
    const repaid = result.filings.find((f) => f.id === 'L2');
    expect(repaid?.filed.ok && repaid.filed.iso).toBe('2019-06-30');
  });

  it('does not flag loans from different lenders', () => {
    const other = dataset([
      loan('L3', 'Loan registered', '2020-01-20', 'Bank A', 12_000_000),
      loan('L4', 'Loan repaid', '2019-06-30', 'Bank B', 12_000_000),
    ]);
    expect(codes(runPipeline(other).issues)).not.toContain('SEQUENCE_ANOMALY');
  });

  it('does not flag a correctly ordered loan', () => {
    const fine = dataset([
      loan('L5', 'Loan registered', '2019-01-20', 'Sample Bank', 12_000_000),
      loan('L6', 'Loan repaid', '2021-06-30', 'Sample Bank', 12_000_000),
    ]);
    expect(codes(runPipeline(fine).issues)).not.toContain('SEQUENCE_ANOMALY');
  });
});

describe('ordering', () => {
  it('sorts by filing date regardless of array order', () => {
    const data = dataset([
      accounts('S3', '2021-10-20', '2020-21', 300, 30),
      accounts('S1', '2019-10-20', '2018-19', 100, 10),
      accounts('S2', '2020-10-20', '2019-20', 200, 20),
    ]);
    expect(runPipeline(data).filings.map((f) => f.id)).toEqual(['S1', 'S2', 'S3']);
  });

  it('produces the same result whatever order the input arrives in', () => {
    const records = [
      incorporation('Z0', '2018-04-02', ['Asha Menon'], 100000),
      accounts('Z1', '2019-10-20', '2018-19', 100, 10),
      accounts('Z2', '2020-10-20', '2019-20', 150, 15),
      annualReturn('Z3', '2019-11-20', '2018-19', 2),
    ];
    const forwards = runPipeline(dataset(records));
    const backwards = runPipeline(dataset([...records].reverse()));

    // rowKey and sourceIndex record where a record sat in the input, so they
    // are expected to differ. Everything a reader sees must not.
    const visible = (r: ReturnType<typeof runPipeline>) =>
      r.years.map((y) => ({
        fy: y.financialYear,
        status: y.status,
        revenue: y.effective?.revenue.lakh ?? null,
        profit: y.effective?.profit.lakh ?? null,
        margin: y.marginPct,
        shareholders: y.shareholders,
      }));

    expect(visible(backwards)).toEqual(visible(forwards));
    expect(backwards.filings.map((f) => f.id)).toEqual(forwards.filings.map((f) => f.id));
    expect(backwards.story).toEqual(forwards.story);
  });
});

describe('malformed and hostile input', () => {
  it('handles an empty filings list', () => {
    const result = runPipeline(dataset([]));
    expect(result.empty).toBe(true);
    expect(codes(result.issues)).toContain('FILINGS_EMPTY');
  });

  it('handles a root that is not an object', () => {
    for (const input of [null, 42, 'text', [], true]) {
      const result = runPipeline(input);
      expect(result.empty).toBe(true);
      expect(result.issues.length).toBeGreaterThan(0);
    }
  });

  it('handles filings that is not an array', () => {
    const result = runPipeline({ company: 'X', filings: 'nope' });
    expect(codes(result.issues)).toContain('FILINGS_NOT_ARRAY');
  });

  it('keeps good records when one record is broken', () => {
    const data = dataset([
      accounts('G1', '2019-10-20', '2018-19', 100, 10),
      'not a record',
      { id: 'G2', form: 'Accounts', filed: '2020-10-20', financial_year: '2019-20' },
      accounts('G3', '2021-10-20', '2020-21', 300, 30),
    ]);
    const result = runPipeline(data);
    expect(result.filings.map((f) => f.id)).toContain('G1');
    expect(result.filings.map((f) => f.id)).toContain('G3');
    expect(codes(result.issues)).toContain('RECORD_NOT_OBJECT');
  });

  it('reports a numeric string instead of coercing it', () => {
    const data = dataset([
      { id: 'T1', form: 'Accounts', filed: '2019-10-20', financial_year: '2018-19', unit: 'lakhs', revenue: '214.7', profit: 18.2 },
    ]);
    const result = runPipeline(data);
    expect(codes(result.issues)).toContain('WRONG_TYPE');
    expect(year(result, '2018-19').effective?.revenue.raw).toBeNull();
  });

  it('keeps an unknown filing type instead of dropping it', () => {
    const data = dataset([
      { id: 'K1', form: 'Charge modified', filed: '2020-01-01', financial_year: null, detail: 'something' },
    ]);
    const result = runPipeline(data);
    expect(codes(result.issues)).toContain('UNKNOWN_FORM');
    expect(result.timeline.map((t) => t.filing.id)).toContain('K1');
  });

  it('survives a very long string without throwing', () => {
    const data = dataset([accounts('V1', '2019-10-20', '2018-19', 100, 10)], {
      company: 'A'.repeat(200_000),
    });
    expect(() => runPipeline(data)).not.toThrow();
  });

  it('survives deeply nested junk', () => {
    let nested: unknown = 'bottom';
    for (let i = 0; i < 2000; i += 1) nested = { nested };
    expect(() => runPipeline(dataset([nested]))).not.toThrow();
  });
});

describe('runPipelineOnText', () => {
  it('turns a syntax error into an issue rather than an exception', () => {
    const result = runPipelineOnText('{ "filings": [');
    expect('parseError' in result).toBe(true);
    if ('parseError' in result) expect(result.parseError.code).toBe('INVALID_JSON');
  });

  it('rejects empty text', () => {
    const result = runPipelineOnText('   ');
    expect('parseError' in result).toBe(true);
  });

  it('accepts valid text', () => {
    const result = runPipelineOnText(JSON.stringify(CLEAN_DATASET));
    expect('parseError' in result).toBe(false);
  });
});

describe('immutability and determinism', () => {
  it('leaves the input object byte-identical', () => {
    const input = JSON.parse(JSON.stringify(CLEAN_DATASET));
    const before = JSON.stringify(input);
    runPipeline(input);
    runPipeline(input, { '2018-19': 'crores' });
    expect(JSON.stringify(input)).toBe(before);
  });

  it('returns deeply equal output on repeated runs', () => {
    const a = runPipeline(CLEAN_DATASET);
    const b = runPipeline(CLEAN_DATASET);
    expect(b.years).toEqual(a.years);
    expect(b.story).toEqual(a.story);
    expect(b.issues).toEqual(a.issues);
  });
});

describe('performance on a large input', () => {
  it('processes 10,000 records within two seconds', () => {
    const many = Array.from({ length: 10_000 }, (_, i) =>
      accounts(`B${i}`, '2020-10-20', `${1900 + (i % 120)}-${String((1901 + (i % 120)) % 100).padStart(2, '0')}`, 100 + i, 10),
    );
    const start = performance.now();
    const result = runPipeline(dataset(many));
    const elapsed = performance.now() - start;
    expect(result.filings.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(2000);
  });

  it('truncates beyond the hard record limit and says so', () => {
    const many = Array.from({ length: 20_050 }, (_, i) =>
      accounts(`H${i}`, '2020-10-20', '2019-20', 100, 10),
    );
    const result = runPipeline(dataset(many));
    expect(codes(result.issues)).toContain('INPUT_TRUNCATED');
  });
});
