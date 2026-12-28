import type { ParsedDate } from './types';

/**
 * Date parsing for filing dates.
 *
 * `new Date(string)` is never used. It accepts US month-first ordering,
 * silently produces Invalid Date for "29/10/2019", and varies between
 * engines. Both accepted formats are matched explicitly and every component
 * is checked against a real calendar, so 2019-02-30 and 2019-13-45 are
 * rejected rather than rolled over into March and the following year.
 */

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_FIRST = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

const MAX_YEAR = 2999;
const MIN_YEAR = 1800;

/**
 * Builds a UTC date and verifies it round-trips. A rolled-over date
 * (31 February becoming 3 March) fails the round-trip and is rejected.
 */
function buildUtc(year: number, month: number, day: number): number | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;

  const time = Date.UTC(year, month - 1, day);
  const back = new Date(time);
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) {
    return null;
  }
  return time;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function parseFilingDate(input: unknown): ParsedDate {
  if (typeof input !== 'string') {
    return {
      ok: false,
      original: input === null || input === undefined ? String(input) : JSON.stringify(input),
      reason: 'The filing date is missing or is not text.',
    };
  }

  const raw = input.trim();
  if (raw === '') {
    return { ok: false, original: input, reason: 'The filing date is empty.' };
  }

  const iso = ISO.exec(raw);
  if (iso) {
    const [, y, m, d] = iso as unknown as [string, string, string, string];
    const time = buildUtc(Number(y), Number(m), Number(d));
    if (time === null) {
      return { ok: false, original: raw, reason: `"${raw}" is not a real calendar date.` };
    }
    return { ok: true, iso: raw, time, original: raw, reformatted: false };
  }

  const dmy = DAY_FIRST.exec(raw);
  if (dmy) {
    const [, d, m, y] = dmy as unknown as [string, string, string, string];
    const day = Number(d);
    const month = Number(m);
    const year = Number(y);

    // Day-first is assumed, matching Indian filing convention. When the
    // second component is above 12 the string cannot be day-first at all,
    // so it is rejected rather than quietly re-read as month-first.
    const time = buildUtc(year, month, day);
    if (time === null) {
      const why =
        month > 12
          ? `"${raw}" is not a valid day/month/year date — ${month} is not a month.`
          : `"${raw}" is not a real calendar date.`;
      return { ok: false, original: raw, reason: why };
    }
    return {
      ok: true,
      iso: `${year}-${pad(month)}-${pad(day)}`,
      time,
      original: raw,
      reformatted: true,
    };
  }

  return {
    ok: false,
    original: raw,
    reason: `"${truncate(raw)}" is not in a recognised date format (expected YYYY-MM-DD or DD/MM/YYYY).`,
  };
}

function truncate(s: string, max = 40): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** Formats an ISO date for display, e.g. "29 Oct 2019". */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatIsoDate(iso: string): string {
  const m = ISO.exec(iso);
  if (!m) return iso;
  const [, y, mo, d] = m as unknown as [string, string, string, string];
  const monthName = MONTHS[Number(mo) - 1] ?? mo;
  return `${Number(d)} ${monthName} ${y}`;
}

export function daysBetween(fromTime: number, toTime: number): number {
  return Math.round((toTime - fromTime) / 86_400_000);
}
