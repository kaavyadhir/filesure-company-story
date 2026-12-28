/**
 * Small hand-built datasets, each isolating one behaviour.
 *
 * These are deliberately not the supplied file: a test that only passes on
 * one company's data proves very little. The supplied file is exercised
 * separately in suppliedDataset.test.ts.
 */

export type RawDataset = {
  company?: unknown;
  note?: unknown;
  filings?: unknown;
};

export function dataset(filings: unknown[], extra: Partial<RawDataset> = {}): RawDataset {
  return { company: 'Test Company Private Limited', filings, ...extra };
}

export function accounts(
  id: string,
  filed: string,
  financial_year: string,
  revenue: number,
  profit: number,
  unit = 'lakhs',
  note?: string,
): Record<string, unknown> {
  const record: Record<string, unknown> = {
    id,
    form: 'Accounts',
    filed,
    financial_year,
    unit,
    revenue,
    profit,
  };
  if (note !== undefined) record.note = note;
  return record;
}

export function annualReturn(
  id: string,
  filed: string,
  financial_year: string,
  shareholders: number,
): Record<string, unknown> {
  return { id, form: 'Annual return', filed, financial_year, shareholders };
}

export function incorporation(
  id: string,
  filed: string,
  directors: string[],
  capital_inr: number,
): Record<string, unknown> {
  return { id, form: 'Incorporation', filed, financial_year: null, directors, capital_inr };
}

export function loan(
  id: string,
  form: 'Loan registered' | 'Loan repaid',
  filed: string,
  lender: string,
  amount_inr: number,
): Record<string, unknown> {
  return { id, form, filed, financial_year: null, lender, amount_inr };
}

/** A clean three-year run with no problems at all. */
export const CLEAN_DATASET = dataset([
  incorporation('A1', '2018-04-02', ['Asha Menon'], 100000),
  accounts('A2', '2019-10-20', '2018-19', 100, 10),
  accounts('A3', '2020-10-20', '2019-20', 150, 15),
  accounts('A4', '2021-10-20', '2020-21', 200, 20),
]);
