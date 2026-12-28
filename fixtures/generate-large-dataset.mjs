/**
 * Generates a large, deliberately hostile filings dataset for stress testing.
 *
 *   node fixtures/generate-large-dataset.mjs
 *
 * Writes fixtures/large-dataset.json. The supplied FileSure dataset at
 * src/data/filings.json is never read or written by this script.
 *
 * The output is not a plausible company. It exists to push on the things that
 * break dashboards: a long year axis, text with no spaces to wrap at, mixed
 * units, bad dates, unknown forms, wrong types, duplicates and conflicts, all
 * at a volume where an accidental O(n²) would show.
 *
 * It is deterministic — same bytes every run — so a test built on it does not
 * go flaky.
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Deterministic PRNG. Seeded once so every run produces identical output. */
function mulberry32(seed) {
  return function next() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261227);
const pick = (list) => list[Math.floor(rand() * list.length)];
const between = (lo, hi) => lo + rand() * (hi - lo);

const FIRST_FY = 1775;
const YEARS = 250;
const UNITS = ['rupees', 'lakhs', 'crores'];

function fyLabel(startYear) {
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

function iso(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** A single token with no spaces — the worst case for text wrapping. */
const UNBREAKABLE = 'Vrndavanachandrashekharanarayanaswamy'.repeat(54); // ~2,000 chars

/** Long but space-separated — tests line wrapping rather than overflow. */
const VERBOSE = Array.from(
  { length: 120 },
  (_, i) => `clause ${i + 1} of the registered particulars`,
).join(', ');

const LONG_COMPANY_NAME =
  'Tarangini Synthetic Stress Test Packaging Logistics Warehousing and Allied ' +
  'Industrial Services (Formerly Known As Another Extremely Long Name Private) ' +
  'Limited — Generated Fixture, Not A Real Company '.repeat(3);

const filings = [];
let n = 0;
const nextId = () => `X${String(++n).padStart(5, '0')}`;

/* ---------------------------------------------------------------- */
/* Incorporation, with one name that cannot be wrapped               */
/* ---------------------------------------------------------------- */

filings.push({
  id: nextId(),
  form: 'Incorporation',
  filed: iso(FIRST_FY, 4, 2),
  financial_year: null,
  directors: [UNBREAKABLE, 'Asha Menon', `Dr. ${VERBOSE}`],
  capital_inr: 100000,
});

/* ---------------------------------------------------------------- */
/* Accounts and annual returns across a very long year axis          */
/* ---------------------------------------------------------------- */

const gapYears = new Set();
for (let i = 0; i < 22; i += 1) gapYears.add(FIRST_FY + Math.floor(between(1, YEARS - 1)));

let revenue = 18.4;
for (let i = 0; i < YEARS; i += 1) {
  const startYear = FIRST_FY + i;
  const fy = fyLabel(startYear);
  revenue = Math.max(1, revenue * between(0.82, 1.35));

  if (!gapYears.has(startYear)) {
    const unit = i % 37 === 0 ? 'crores' : i % 23 === 0 ? 'rupees' : 'lakhs';
    const scale = unit === 'crores' ? 0.01 : unit === 'rupees' ? 100000 : 1;
    filings.push({
      id: nextId(),
      form: 'Accounts',
      filed: iso(startYear + 1, 10, 20 + (i % 9)),
      financial_year: fy,
      unit,
      revenue: Number((revenue * scale).toFixed(4)),
      profit: Number((revenue * scale * between(-0.2, 0.18)).toFixed(4)),
    });
  }

  if (i % 3 !== 2) {
    filings.push({
      id: nextId(),
      form: 'Annual return',
      filed: iso(startYear + 1, 11, 15 + (i % 10)),
      financial_year: fy,
      shareholders: 2 + Math.floor(i / 8),
    });
  }
}

/* ---------------------------------------------------------------- */
/* Events, including very long party names                           */
/* ---------------------------------------------------------------- */

const LENDERS = [
  'Sample Bank',
  'Second Sample Bank',
  `The ${VERBOSE} Co-operative Bank Limited`,
  UNBREAKABLE,
];

for (let i = 0; i < 620; i += 1) {
  const year = FIRST_FY + 2 + Math.floor(between(0, YEARS - 4));
  const kind = i % 4;
  if (kind === 0) {
    filings.push({
      id: nextId(),
      form: 'Loan registered',
      filed: iso(year, 1 + (i % 12), 1 + (i % 28)),
      financial_year: null,
      lender: pick(LENDERS),
      amount_inr: Math.round(between(100000, 500000000)),
    });
  } else if (kind === 1) {
    filings.push({
      id: nextId(),
      form: 'Loan repaid',
      filed: iso(year + 1, 1 + (i % 12), 1 + (i % 28)),
      financial_year: null,
      lender: pick(LENDERS),
      amount_inr: Math.round(between(100000, 500000000)),
    });
  } else if (kind === 2) {
    filings.push({
      id: nextId(),
      form: i % 8 === 2 ? 'Director joined' : 'Director left',
      filed: iso(year, 1 + (i % 12), 1 + (i % 28)),
      financial_year: null,
      name: i % 40 === 2 ? UNBREAKABLE : `Director ${i} Surname`,
    });
  } else {
    filings.push({
      id: nextId(),
      form: 'Share allotment',
      filed: iso(year, 1 + (i % 12), 1 + (i % 28)),
      financial_year: null,
      shares: Math.round(between(100, 2000000)),
      raised_inr: Math.round(between(100000, 900000000)),
    });
  }
}

/* ---------------------------------------------------------------- */
/* Pathological records                                              */
/* ---------------------------------------------------------------- */

const awkward = [
  // Exact duplicate, written in the other date format.
  { id: 'DUP001', form: 'Accounts', filed: '2001-10-20', financial_year: '2000-01', unit: 'lakhs', revenue: 500, profit: 50 },
  { id: 'DUP001', form: 'Accounts', filed: '20/10/2001', financial_year: '2000-01', unit: 'lakhs', revenue: 500, profit: 50 },

  // Two filings that disagree, neither marked as a revision.
  { id: 'CON001', form: 'Accounts', filed: '2003-10-20', financial_year: '2002-03', unit: 'lakhs', revenue: 610, profit: 60 },
  { id: 'CON002', form: 'Accounts', filed: '2003-12-20', financial_year: '2002-03', unit: 'lakhs', revenue: 640, profit: 55 },

  // A properly marked revision, with a very long note.
  { id: 'REV001', form: 'Accounts', filed: '2005-10-20', financial_year: '2004-05', unit: 'lakhs', revenue: 700, profit: 70 },
  { id: 'REV002', form: 'Accounts', filed: '2005-12-20', financial_year: '2004-05', unit: 'lakhs', revenue: 720, profit: 65, note: `Revised. ${VERBOSE}` },

  // Dates that are not real days.
  { id: 'BAD001', form: 'Accounts', filed: '2007-02-30', financial_year: '2006-07', unit: 'lakhs', revenue: 800, profit: 80 },
  { id: 'BAD002', form: 'Annual return', filed: '2008-13-45', financial_year: '2007-08', shareholders: 9 },
  { id: 'BAD003', form: 'Loan repaid', filed: 'last Tuesday', financial_year: null, lender: 'Sample Bank', amount_inr: 5000 },

  // Wrong types where numbers belong.
  { id: 'TYP001', form: 'Accounts', filed: '2010-10-20', financial_year: '2009-10', unit: 'lakhs', revenue: '912.5', profit: 90 },
  { id: 'TYP002', form: 'Accounts', filed: '2011-10-20', financial_year: '2010-11', unit: 'lakhs', revenue: null, profit: 95 },

  // An unrecognised unit.
  { id: 'UNI001', form: 'Accounts', filed: '2012-10-20', financial_year: '2011-12', unit: 'thousands of dollars', revenue: 4000, profit: 300 },

  // Filing types this dashboard has no layout for, one with a huge name.
  { id: 'UNK001', form: 'Charge modified', filed: '2013-03-03', financial_year: null, particulars: VERBOSE },
  { id: 'UNK002', form: `Form ${UNBREAKABLE}`, filed: '2013-04-04', financial_year: null, detail: UNBREAKABLE },

  // Structurally broken entries.
  'this is a string, not a record',
  42,
  null,
  [],
  { id: 'NOFORM', filed: '2014-05-05' },
  { form: 'Accounts', filed: '2015-10-20', financial_year: '2014-15', unit: 'lakhs', revenue: 100, profit: 10 },

  // Unicode and emoji.
  { id: 'UNI002', form: 'Director joined', filed: '2016-06-06', financial_year: null, name: 'काव्या ध‍ीर 🧾📊 Ω≈ç√∫˜µ' },

  // A closing event dated before its opening event.
  { id: 'SEQ001', form: 'Loan registered', filed: '2018-01-20', financial_year: null, lender: 'Ordering Test Bank', amount_inr: 12000000 },
  { id: 'SEQ002', form: 'Loan repaid', filed: '2017-06-30', financial_year: null, lender: 'Ordering Test Bank', amount_inr: 12000000 },
];

filings.push(...awkward);

const dataset = {
  note:
    'Synthetic stress-test fixture. Every company, person, bank and figure here is invented ' +
    'and the data is deliberately malformed in places. It is not the FileSure sample dataset.',
  company: LONG_COMPANY_NAME,
  filings,
};

const outPath = join(HERE, 'large-dataset.json');
mkdirSync(HERE, { recursive: true });
writeFileSync(outPath, JSON.stringify(dataset, null, 1));

const bytes = JSON.stringify(dataset).length;
console.log(`Wrote ${outPath}`);
console.log(`  records:      ${filings.length}`);
console.log(`  size:         ${(bytes / 1024 / 1024).toFixed(2)} MB`);
console.log(`  longest field:${UNBREAKABLE.length} chars, no spaces`);
