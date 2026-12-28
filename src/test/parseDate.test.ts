import { describe, expect, it } from 'vitest';
import { formatIsoDate, parseFilingDate } from '../domain/parseDate';

describe('parseFilingDate', () => {
  it('reads an ISO date', () => {
    const r = parseFilingDate('2019-10-29');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.iso).toBe('2019-10-29');
      expect(r.reformatted).toBe(false);
    }
  });

  it('reads a day-first date and reports that it reformatted it', () => {
    const r = parseFilingDate('29/10/2019');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.iso).toBe('2019-10-29');
      expect(r.reformatted).toBe(true);
      expect(r.original).toBe('29/10/2019');
    }
  });

  it('gives both formats of the same day an identical timestamp', () => {
    const iso = parseFilingDate('2019-10-29');
    const dmy = parseFilingDate('29/10/2019');
    expect(iso.ok && dmy.ok).toBe(true);
    if (iso.ok && dmy.ok) expect(iso.time).toBe(dmy.time);
  });

  it('rejects a month-first date rather than silently reading it as a different day', () => {
    const r = parseFilingDate('10/29/2019');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/not a month/i);
  });

  // Invalid calendar dates — the case `new Date()` silently rolls over.
  it.each([
    ['2019-02-30', 'February never has 30 days'],
    ['2019-13-45', 'month 13 does not exist'],
    ['2021-02-29', '2021 is not a leap year'],
    ['2019-04-31', 'April has 30 days'],
    ['31/02/2019', 'day-first February overflow'],
    ['2019-00-10', 'month zero'],
    ['2019-01-00', 'day zero'],
  ])('rejects %s (%s)', (input) => {
    expect(parseFilingDate(input).ok).toBe(false);
  });

  it('accepts a real leap day', () => {
    expect(parseFilingDate('2020-02-29').ok).toBe(true);
  });

  it('never rolls an invalid date forward into the next month', () => {
    const r = parseFilingDate('2019-02-30');
    expect(r.ok).toBe(false);
    // The rolled-over value that a naive parser would have produced.
    expect(JSON.stringify(r)).not.toContain('2019-03-02');
  });

  it.each([null, undefined, 12345, '', '   ', {}, [], 'yesterday', '2019/10/29', '29-10-2019'])(
    'rejects unusable input %s without throwing',
    (input) => {
      expect(() => parseFilingDate(input)).not.toThrow();
      expect(parseFilingDate(input).ok).toBe(false);
    },
  );

  it('formats an ISO date for reading', () => {
    expect(formatIsoDate('2019-10-29')).toBe('29 Oct 2019');
  });
});
