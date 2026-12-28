import { describe, expect, it } from 'vitest';
import source from '../data/filings.json';
import { runPipeline } from '../domain/pipeline';
import { accounts, dataset } from './fixtures';
import type { Issue } from '../domain/types';

/**
 * Regressions for issues found during manual review of the rendered output.
 * Each block names the defect it locks down.
 */

function story(result: ReturnType<typeof runPipeline>): string {
  return result.story.paragraphs.map((p) => p.text).join(' ');
}

function find(issues: ReadonlyArray<Issue>, code: string): Issue | undefined {
  return issues.find((i) => i.code === code);
}

describe('year-on-year counting must not jump a missing year', () => {
  /**
   * The defect: usableYears() compacted the series and dropped the gap rows,
   * after which every adjacent pair in the compacted array was treated as a
   * year-on-year step. FY2019-20 and FY2021-22 were therefore compared as if
   * consecutive, inflating the count from 6 comparisons to 7.
   */
  it('counts only genuinely consecutive years in the supplied dataset', () => {
    const text = story(runPipeline(source));
    expect(text).toMatch(/rose in 4, fell in 2 of the 6 year-on-year comparisons/i);
    expect(text).not.toMatch(/of the 7 year-on-year comparisons/i);
    expect(text).not.toMatch(/rose in 5, fell in 2/i);
  });

  it('labels the comparison across the gap as a multi-year change', () => {
    const text = story(runPipeline(source));
    expect(text).toMatch(
      /FY 2019-20 to FY 2021-22 is a two-year change, from ₹198\.40 L|FY 2019-20 to FY 2021-22 is a two-year change/i,
    );
    expect(text).toMatch(/It is not a year-on-year comparison/i);
  });

  it('counts correctly on a minimal fixture with one gap', () => {
    // 100 -> 150 (up), gap, 120 -> 200 (up): two consecutive steps, one span.
    const data = dataset([
      accounts('A', '2018-10-20', '2017-18', 100, 10),
      accounts('B', '2019-10-20', '2018-19', 150, 15),
      accounts('C', '2021-10-20', '2020-21', 120, 12),
      accounts('D', '2022-10-20', '2021-22', 200, 20),
    ]);
    const text = story(runPipeline(data));
    expect(text).toMatch(/rose in every one of the 2 year-on-year comparisons/i);
    expect(text).toMatch(/FY 2018-19 to FY 2020-21 is a two-year change/i);
  });

  it('names a three-year gap as such', () => {
    const data = dataset([
      accounts('A', '2018-10-20', '2017-18', 100, 10),
      accounts('B', '2022-10-20', '2021-22', 200, 20),
    ]);
    const text = story(runPipeline(data));
    expect(text).toMatch(/is a four-year change/i);
    expect(text).toMatch(/no two consecutive years both carry a figure/i);
  });

  it('makes no year-on-year claim when every year is isolated', () => {
    const data = dataset([
      accounts('A', '2018-10-20', '2017-18', 100, 10),
      accounts('B', '2021-10-20', '2020-21', 200, 20),
    ]);
    const text = story(runPipeline(data));
    expect(text).not.toMatch(/year-on-year comparisons available/i);
  });

  it('still counts every step when there is no gap at all', () => {
    const data = dataset([
      accounts('A', '2018-10-20', '2017-18', 100, 10),
      accounts('B', '2019-10-20', '2018-19', 150, 15),
      accounts('C', '2020-10-20', '2019-20', 120, 12),
    ]);
    const text = story(runPipeline(data));
    expect(text).toMatch(/rose in 1, fell in 1 of the 2 year-on-year comparisons/i);
    expect(text).not.toMatch(/multi-year|two-year change/i);
  });
});

describe('record counts are stated plainly', () => {
  it('reports 19 source records and 18 unique filings for the supplied dataset', () => {
    const o = runPipeline(source).overview;
    expect(o.sourceRecordCount).toBe(19);
    expect(o.parsedRecordCount).toBe(19);
    expect(o.totalRecords).toBe(18);
    expect(o.duplicatesRemoved).toBe(1);
    expect(o.unreadableRecords).toBe(0);
  });

  it('separates unreadable records from collapsed duplicates', () => {
    const data = dataset([
      accounts('A', '2018-10-20', '2017-18', 100, 10),
      accounts('A', '2018-10-20', '2017-18', 100, 10),
      'junk',
    ]);
    const o = runPipeline(data).overview;
    expect(o.sourceRecordCount).toBe(3);
    expect(o.parsedRecordCount).toBe(2);
    expect(o.totalRecords).toBe(1);
    expect(o.duplicatesRemoved).toBe(1);
    expect(o.unreadableRecords).toBe(1);
  });
});

describe('transformations are separated from defects', () => {
  it('records unit normalisation as a transformation, not a finding', () => {
    const issue = find(runPipeline(source).issues, 'UNITS_NORMALISED');
    expect(issue).toBeDefined();
    expect(issue?.kind).toBe('transformation');
    expect(issue?.severity).toBe('info');
    expect(issue?.resolution).toMatch(/not a fault in the filings/i);
  });

  it('spells out the conversion arithmetic', () => {
    const issue = find(runPipeline(source).issues, 'UNITS_NORMALISED');
    expect(issue?.detail).toMatch(/crores were multiplied by 100/i);
    expect(issue?.detail).toMatch(/rupees were divided by 1,00,000/i);
  });

  it('records chronological sorting as a transformation', () => {
    const issue = find(runPipeline(source).issues, 'ORDER_NORMALISED');
    expect(issue).toBeDefined();
    expect(issue?.kind).toBe('transformation');
    expect(issue?.resolution).toMatch(/no date was altered/i);
  });

  it('does not claim a reordering when the file is already in order', () => {
    const data = dataset([
      accounts('A', '2018-10-20', '2017-18', 100, 10),
      accounts('B', '2019-10-20', '2018-19', 150, 15),
    ]);
    expect(find(runPipeline(data).issues, 'ORDER_NORMALISED')).toBeUndefined();
  });

  it('does not report a unit conversion when every figure is already in lakhs', () => {
    const data = dataset([
      accounts('A', '2018-10-20', '2017-18', 100, 10),
      accounts('B', '2019-10-20', '2018-19', 150, 15),
    ]);
    expect(find(runPipeline(data).issues, 'UNITS_NORMALISED')).toBeUndefined();
  });

  it('tags every other issue as a finding', () => {
    const issues = runPipeline(source).issues;
    const transformationCodes = new Set(['UNITS_NORMALISED', 'ORDER_NORMALISED']);
    for (const issue of issues) {
      expect(issue.kind).toBe(transformationCodes.has(issue.code) ? 'transformation' : 'finding');
    }
  });
});

describe('the board is described as recorded, not as current', () => {
  it('never claims to know the present-day board', () => {
    const text = story(runPipeline(source));
    expect(text).toMatch(/the most recent board these filings record is/i);
    expect(text).not.toMatch(/board on record today|currently on record|directors now/i);
  });

  it('exposes the date of the last board change so the claim can be dated', () => {
    expect(runPipeline(source).overview.lastBoardChangeOn).toBe('2020-12-02');
  });
});

describe('no chronological claim from an unreadable date', () => {
  /**
   * The defect: records with an unparseable date sort to the end of the
   * filing-date order, so taking the last element named one of them as
   * "the most recent filed on an unreadable date".
   */
  const withBadDate = dataset([
    { id: 'S1', form: 'Share allotment', filed: '2019-02-15', financial_year: null, shares: 100, raised_inr: 500000 },
    { id: 'S2', form: 'Share allotment', filed: '2021-06-10', financial_year: null, shares: 200, raised_inr: 900000 },
    { id: 'S3', form: 'Share allotment', filed: 'last Tuesday', financial_year: null, shares: 300, raised_inr: 100000 },
  ]);

  it('names the latest record that actually has a date', () => {
    const text = story(runPipeline(withBadDate));
    expect(text).toMatch(/the most recent filed on 10 Jun 2021/);
  });

  it('never calls an unreadable date the most recent', () => {
    const text = story(runPipeline(withBadDate));
    expect(text).not.toMatch(/unreadable date/i);
  });

  it('drops the claim entirely when no record has a usable date', () => {
    const allBad = dataset([
      { id: 'S1', form: 'Share allotment', filed: 'sometime', financial_year: null, shares: 100, raised_inr: 500000 },
      { id: 'S2', form: 'Share allotment', filed: 'later', financial_year: null, shares: 200, raised_inr: 900000 },
    ]);
    const text = story(runPipeline(allBad));
    expect(text).toMatch(/was raised across 2 share allotments/);
    expect(text).not.toMatch(/most recent/i);
    expect(text).not.toMatch(/unreadable/i);
  });

  it('omits the date on a lone allotment that has no usable one', () => {
    const one = dataset([
      { id: 'S1', form: 'Share allotment', filed: 'whenever', financial_year: null, shares: 100, raised_inr: 500000 },
    ]);
    const text = story(runPipeline(one));
    expect(text).toMatch(/was raised through a share allotment/);
    expect(text).not.toMatch(/filed on/i);
  });

  it('omits the date on a lone charge that has no usable one', () => {
    const one = dataset([
      { id: 'L1', form: 'Loan registered', filed: 'whenever', financial_year: null, lender: 'A Bank', amount_inr: 100000 },
    ]);
    const text = story(runPipeline(one));
    expect(text).toMatch(/a charge of/);
    expect(text).not.toMatch(/registered on/i);
  });

  it('still reports the date when it is readable', () => {
    const good = dataset([
      { id: 'L1', form: 'Loan registered', filed: '2020-01-20', financial_year: null, lender: 'A Bank', amount_inr: 100000 },
    ]);
    expect(story(runPipeline(good))).toMatch(/was registered on 20 Jan 2020/);
  });
});

describe('the dataset note is carried through for display', () => {
  it('reads the note from the supplied file', () => {
    expect(runPipeline(source).overview.datasetNote).toBe(
      'This company and every figure are made up.',
    );
  });

  it('is null when the file carries no note', () => {
    const data = dataset([accounts('A', '2018-10-20', '2017-18', 100, 10)]);
    expect(runPipeline(data).overview.datasetNote).toBeNull();
  });
});
