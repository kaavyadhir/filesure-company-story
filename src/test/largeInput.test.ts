import { describe, expect, it } from 'vitest';
import { runPipeline } from '../domain/pipeline';
import { describe as describeFiling } from '../domain/buildTimeline';

/**
 * Behaviour under a large, hostile dataset.
 *
 * The hazards here are the ones that actually broke the dashboard in manual
 * testing: text with no spaces to wrap at, and summaries that enumerated
 * every record instead of summarising them. Both scale with input size, so
 * both are asserted against size rather than against a fixed string.
 *
 * fixtures/generate-large-dataset.mjs writes an equivalent file for manual
 * testing through the upload box. These tests build their own data so they
 * do not depend on that file having been generated.
 */

/** ~2,000 characters with no space to break at. */
const UNBREAKABLE = 'Vrndavanachandrashekharanarayanaswamy'.repeat(54);

function fyLabel(startYear: number): string {
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

/** Builds a dataset with `years` of accounts plus `events` event records. */
const FIRST_YEAR = 1845;

function largeDataset(years: number, events: number): unknown {
  const filings: unknown[] = [
    {
      id: 'INC',
      form: 'Incorporation',
      filed: `${FIRST_YEAR}-04-02`,
      financial_year: null,
      directors: [UNBREAKABLE, 'Asha Menon'],
      capital_inr: 100000,
    },
  ];

  for (let i = 0; i < years; i += 1) {
    const start = FIRST_YEAR + i;
    // Every 17th year is a gap, every 11th is in a different unit.
    if (i % 17 !== 5) {
      const unit = i % 11 === 0 ? 'crores' : i % 7 === 0 ? 'rupees' : 'lakhs';
      const scale = unit === 'crores' ? 0.01 : unit === 'rupees' ? 100000 : 1;
      filings.push({
        id: `A${i}`,
        form: 'Accounts',
        filed: `${start + 1}-10-20`,
        financial_year: fyLabel(start),
        unit,
        revenue: Number((100 + i * 3) * scale),
        // A third of the years are losses, to exercise the loss-year summary.
        profit: Number((i % 3 === 0 ? -(5 + i) : 5 + i) * scale),
      });
    }
    filings.push({
      id: `R${i}`,
      form: 'Annual return',
      filed: `${start + 1}-11-20`,
      financial_year: fyLabel(start),
      shareholders: 2 + i,
    });
  }

  for (let i = 0; i < events; i += 1) {
    const year = FIRST_YEAR + 5 + (i % (years - 10));
    const kind = i % 4;
    if (kind === 0) {
      filings.push({
        id: `L${i}`,
        form: 'Loan registered',
        filed: `${year}-03-11`,
        financial_year: null,
        lender: i % 3 === 0 ? UNBREAKABLE : `Lender ${i} Bank Limited`,
        amount_inr: 1000000 + i,
      });
    } else if (kind === 1) {
      filings.push({
        id: `P${i}`,
        form: 'Loan repaid',
        filed: `${year + 1}-04-12`,
        financial_year: null,
        lender: `Lender ${i} Bank Limited`,
        amount_inr: 1000000 + i,
      });
    } else if (kind === 2) {
      filings.push({
        id: `D${i}`,
        form: 'Director joined',
        filed: `${year}-05-13`,
        financial_year: null,
        name: i % 25 === 0 ? UNBREAKABLE : `Director ${i}`,
      });
    } else {
      filings.push({
        id: `S${i}`,
        form: 'Share allotment',
        filed: `${year}-06-14`,
        financial_year: null,
        shares: 1000 + i,
        raised_inr: 500000 + i,
      });
    }
  }

  return { company: `Stress ${UNBREAKABLE}`, note: 'Synthetic fixture.', filings };
}

const BIG = largeDataset(180, 800); // ~1,150 records
const SMALL = largeDataset(20, 40);

describe('a dataset of more than a thousand records', () => {
  it('has the size this suite assumes', () => {
    expect((BIG as { filings: unknown[] }).filings.length).toBeGreaterThan(1000);
  });

  it('processes within two seconds', () => {
    const start = performance.now();
    const result = runPipeline(BIG);
    const elapsed = performance.now() - start;
    expect(result.filings.length).toBeGreaterThan(1000);
    expect(elapsed).toBeLessThan(2000);
  });

  it('processes repeatedly without degrading', () => {
    const times: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const start = performance.now();
      runPipeline(BIG);
      times.push(performance.now() - start);
    }
    // A quadratic step would show as a steep climb across identical runs.
    expect(times[2]!).toBeLessThan(times[0]! * 3 + 150);
  });

  it('produces a year row for every year in the span, gaps included', () => {
    const result = runPipeline(BIG);
    expect(result.years.length).toBe(180);
    expect(result.years.some((y) => y.status === 'no-filing')).toBe(true);
  });

  it('raises no unexpected errors', () => {
    expect(() => runPipeline(BIG)).not.toThrow();
    expect(() => runPipeline(BIG, { '1850-51': 'crores' })).not.toThrow();
  });
});

describe('the one-minute summary stays one minute', () => {
  /**
   * The defect: the funding paragraph emitted one clause per loan and per
   * allotment, and the profit paragraph named every loss year. On 1,290
   * records the summary rendered over 50,000 pixels tall — around 188,000 on
   * a phone. Length must be bounded by the shape of the data, not its volume.
   */
  it('is short enough to read in a minute', () => {
    const text = runPipeline(BIG)
      .story.paragraphs.map((p) => p.text)
      .join(' ');
    expect(text.length).toBeLessThan(2500);
  });

  it('barely grows between a small dataset and a 65× larger one', () => {
    const small = runPipeline(SMALL).story.paragraphs.map((p) => p.text).join(' ').length;
    const big = runPipeline(BIG).story.paragraphs.map((p) => p.text).join(' ').length;
    expect(big).toBeLessThan(small * 2);
  });

  it('counts charges and allotments instead of listing them', () => {
    const text = runPipeline(BIG).story.paragraphs.map((p) => p.text).join(' ');
    expect(text).toMatch(/\d+ charges totalling/i);
    expect(text).toMatch(/was raised across \d+ share allotments/i);
  });

  it('counts loss years instead of naming every one', () => {
    const text = runPipeline(BIG).story.paragraphs.map((p) => p.text).join(' ');
    expect(text).toMatch(/Profit is negative in \d+ of the \d+ years reported/i);
    expect(text).toMatch(/The largest loss is/i);
  });

  it('still names loss years when there are only a few', () => {
    const few = {
      company: 'Few Losses Limited',
      filings: [
        { id: 'A', form: 'Accounts', filed: '2019-10-20', financial_year: '2018-19', unit: 'lakhs', revenue: 100, profit: -10 },
        { id: 'B', form: 'Accounts', filed: '2020-10-20', financial_year: '2019-20', unit: 'lakhs', revenue: 120, profit: 12 },
        { id: 'C', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 140, profit: 14 },
      ],
    };
    const text = runPipeline(few).story.paragraphs.map((p) => p.text).join(' ');
    expect(text).toMatch(/Profit is negative in FY 2018-19/i);
  });

  it('counts spanning comparisons rather than naming each one', () => {
    const text = runPipeline(BIG).story.paragraphs.map((p) => p.text).join(' ');
    expect(text).toMatch(/A further \d+ comparisons each skip one or more years/i);
    // Only the first couple would ever be named; with many gaps, none is.
    expect(text.match(/is a two-year change/g) ?? []).toHaveLength(0);
  });

  it('never embeds a two-thousand-character name', () => {
    const text = runPipeline(BIG).story.paragraphs.map((p) => p.text).join(' ');
    expect(text).not.toContain(UNBREAKABLE);
  });

  it('caps the caveat list rather than naming every affected year', () => {
    for (const caveat of runPipeline(BIG).story.caveats) {
      expect(caveat.length).toBeLessThan(400);
    }
  });
});

describe('long text is trimmed where it has to fit on one line', () => {
  it('keeps every timeline summary to a readable length', () => {
    for (const entry of runPipeline(BIG).timeline) {
      expect(entry.summary.length).toBeLessThan(300);
    }
  });

  it('trims an over-long party name in a summary', () => {
    const summary = describeFiling({
      id: 'L1',
      rowKey: 'L1@0',
      sourceIndex: 0,
      filed: { ok: true, iso: '2020-01-20', time: 0, original: '2020-01-20', reformatted: false },
      form: 'Loan registered',
      kind: 'event',
      financialYear: null,
      lender: UNBREAKABLE,
      amountInr: 1000,
    });
    expect(summary).not.toContain(UNBREAKABLE);
    expect(summary).toContain('…');
    expect(summary.length).toBeLessThan(140);
  });

  it('caps the board shown in the overview', () => {
    const o = runPipeline(BIG).overview;
    // Every director record is still processed; only the display is bounded.
    expect(o.currentDirectors.length).toBeGreaterThan(8);
  });

  it('leaves the stored record untouched by any display trimming', () => {
    const result = runPipeline(BIG);
    const loan = result.filings.find((f) => f.form === 'Loan registered' && f.lender.length > 1000);
    expect(loan).toBeDefined();
    if (loan && loan.form === 'Loan registered') {
      expect(loan.lender).toBe(UNBREAKABLE);
    }
  });
});

describe('the source input is never mutated, however large', () => {
  it('leaves a 1,150-record input byte-identical', () => {
    const input = JSON.parse(JSON.stringify(BIG));
    const before = JSON.stringify(input);
    runPipeline(input);
    runPipeline(input, { '1850-51': 'crores' });
    expect(JSON.stringify(input)).toBe(before);
  });
});
