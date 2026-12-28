import { describe, expect, it } from 'vitest';
import source from '../data/filings.json';
import { runPipeline } from '../domain/pipeline';
import type { IssueCode } from '../domain/types';

/**
 * Characterisation tests for the dataset supplied with the assignment.
 *
 * These lock in the findings from the analysis so a future change to the
 * pipeline cannot quietly alter how this file is read. The general rules
 * themselves are tested against separate fixtures in pipeline.test.ts.
 */

const result = runPipeline(source);
const codes = new Set<IssueCode>(result.issues.map((i) => i.code));

function row(fy: string) {
  const r = result.years.find((y) => y.financialYear === fy);
  if (!r) throw new Error(`missing ${fy}`);
  return r;
}

describe('the supplied dataset', () => {
  it('reads the company name', () => {
    expect(result.overview.name).toBe('Tarangini Packaging Private Limited');
  });

  it('collapses the duplicated S1081 record', () => {
    expect(result.filings.filter((f) => f.id === 'S1081')).toHaveLength(1);
    expect(codes.has('DUPLICATE_RECORD')).toBe(true);
  });

  it('normalises the one day-first date', () => {
    expect(codes.has('DATE_FORMAT_NORMALISED')).toBe(true);
    const s1081 = result.filings.find((f) => f.id === 'S1081');
    expect(s1081?.filed.ok && s1081.filed.iso).toBe('2019-10-29');
  });

  it('converts the three units onto one scale', () => {
    expect(row('2016-17').effective?.revenue.lakh).toBeCloseTo(18.4, 4);
    expect(row('2017-18').effective?.revenue.lakh).toBeCloseTo(96.4, 4);
    expect(row('2022-23').effective?.revenue.lakh).toBeCloseTo(638, 4);
  });

  it('uses the revised FY2021-22 filing and keeps the original', () => {
    const r = row('2021-22');
    expect(r.status).toBe('revised');
    expect(r.effective?.id).toBe('S1171');
    expect(r.effective?.revenue.lakh).toBeCloseTo(412.9, 4);
    expect(r.superseded.map((s) => s.id)).toEqual(['S1166']);
  });

  it('shows FY2020-21 as a gap with no figures', () => {
    const r = row('2020-21');
    expect(r.status).toBe('no-filing');
    expect(r.effective).toBeNull();
    expect(r.marginPct).toBeNull();
  });

  it('covers every year from 2016-17 to 2024-25', () => {
    expect(result.years.map((y) => y.financialYear)).toEqual([
      '2016-17',
      '2017-18',
      '2018-19',
      '2019-20',
      '2020-21',
      '2021-22',
      '2022-23',
      '2023-24',
      '2024-25',
    ]);
  });

  it('keeps the two loss years negative', () => {
    expect(row('2016-17').effective?.profit.lakh).toBeCloseTo(-3.1, 4);
    expect(row('2019-20').effective?.profit.lakh).toBeCloseTo(-22.6, 4);
  });

  it('flags FY2023-24 as a suspected unit problem but shows it as filed', () => {
    expect(codes.has('UNIT_SUSPECT')).toBe(true);
    const r = row('2023-24');
    expect(r.unitSuspect).toBe(true);
    expect(r.effective?.revenue.lakh).toBeCloseTo(8.91, 4);
    const issue = result.issues.find((i) => i.code === 'UNIT_SUSPECT');
    expect(issue?.confirmed).toBe(false);
  });

  it('reinterprets FY2023-24 only when asked', () => {
    const overridden = runPipeline(source, { '2023-24': 'crores' });
    const r = overridden.years.find((y) => y.financialYear === '2023-24');
    expect(r?.effective?.revenue.lakh).toBeCloseTo(891, 4);
    expect(r?.effective?.revenue.raw).toBe(8.91);
    expect(overridden.years.find((y) => y.financialYear === '2022-23')?.effective?.revenue.lakh).toBeCloseTo(638, 4);
  });

  it('still shows the FY2023-24 warning while the override is on', () => {
    const overridden = runPipeline(source, { '2023-24': 'crores' });
    const issue = overridden.issues.find((i) => i.code === 'UNIT_SUSPECT');
    expect(issue).toBeDefined();
    expect(overridden.years.find((y) => y.financialYear === '2023-24')?.unitSuspect).toBe(true);
  });

  it('describes the hypothetical honestly in the caveats when it is switched on', () => {
    const asFiled = runPipeline(source).story.caveats.join(' ');
    expect(asFiled).toMatch(/shown exactly as filed and has not been corrected/i);

    const overridden = runPipeline(source, { '2023-24': 'crores' }).story.caveats.join(' ');
    expect(overridden).toMatch(/alternative reading you switched on/i);
    expect(overridden).toMatch(/the filing itself still says 8\.91 lakhs/i);
    expect(overridden).not.toMatch(/has not been corrected/i);
  });

  it('flags the loan ordering as suspected, not confirmed', () => {
    const issue = result.issues.find((i) => i.code === 'SEQUENCE_ANOMALY');
    expect(issue).toBeDefined();
    expect(issue?.confirmed).toBe(false);
    expect(issue?.affected).toContain('S1190');
  });

  it('notes the FY2019-20 filing lag against the company\'s own pattern', () => {
    const issue = result.issues.find((i) => i.code === 'FILING_LAG_OUTLIER');
    expect(issue).toBeDefined();
    expect(issue?.affected).toContain('2019-20');
    expect(issue?.detail).toMatch(/not a statement about any statutory deadline/i);
  });

  it('rebuilds the board from the incorporation record and the two changes', () => {
    expect(result.overview.foundingDirectors).toEqual(['Meera Joshi', 'Arvind Rao']);
    expect([...result.overview.currentDirectors].sort()).toEqual(['Farah Khan', 'Meera Joshi']);
  });

  it('reads the latest shareholder count', () => {
    expect(result.overview.latestShareholders).toEqual({ count: 5, financialYear: '2022-23' });
  });

  it('does not describe the company as growing steadily', () => {
    const text = result.story.paragraphs.map((p) => p.text).join(' ');
    expect(text).not.toMatch(/stead(y|ily)/i);
    expect(text).not.toMatch(/consistent growth/i);
  });

  it('names the FY2023-24 fall in the story rather than glossing over it', () => {
    const text = result.story.paragraphs.map((p) => p.text).join(' ');
    expect(text).toMatch(/largest fall is in FY 2023-24/i);
    expect(text).toMatch(/suspected unit problem/i);
  });

  it('counts the rises and falls honestly', () => {
    const text = result.story.paragraphs.map((p) => p.text).join(' ');
    // Eight years carry a usable revenue figure, but FY2020-21 is a gap, so
    // only six pairs are genuinely consecutive: four rises and two falls
    // (FY2019-20 and the suspect FY2023-24). The FY2019-20 to FY2021-22 pair
    // straddles the gap and is reported as a two-year change instead.
    expect(text).toMatch(/rose in 4, fell in 2 of the 6 year-on-year comparisons/i);
    expect(text).toMatch(/FY 2019-20 to FY 2021-22 is a two-year change/i);
  });

  it('leaves the source file untouched', () => {
    const before = JSON.stringify(source);
    runPipeline(source);
    runPipeline(source, { '2023-24': 'crores' });
    expect(JSON.stringify(source)).toBe(before);
  });
});
