import { useCallback, useEffect, useRef, useState } from 'react';
import { fyPeriod } from '../domain/financialYear';
import { formatIsoDate } from '../domain/parseDate';
import type { AccountsFiling, FinancialYearRow } from '../domain/types';
import { formatLakh, formatOriginal, formatPercent, formatSignedLakh } from '../domain/units';
import { Card, Pill, ShowMore } from './Primitives';

/**
 * Year-wise records: what was filed, in what unit, and what that becomes on
 * a common scale.
 *
 * Superseded filings expand under their year rather than being hidden, and a
 * year whose filings conflict lists every version instead of showing one.
 *
 * On narrow screens the table is replaced by one card per year. Nine columns
 * cannot be read on a phone, and a horizontal scrollbar is not a fix.
 */
/**
 * Years rendered before the table is capped. Recent years are kept, because
 * that is what a reader looks at first; the rest are one click away.
 */
const YEAR_LIMIT = 40;

export function FinancialTable({ years }: { years: ReadonlyArray<FinancialYearRow> }) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [showAllYears, setShowAllYears] = useState(false);
  const visible = showAllYears ? years : years.slice(-YEAR_LIMIT);

  const toggle = (fy: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(fy)) next.delete(fy);
      else next.add(fy);
      return next;
    });

  return (
    <Card
      id="year-wise"
      title="Year-wise financial records"
      hint="Original figures and units are kept beside the normalised values. Nothing here is rounded away."
    >
      <ScrollableTable>
        <table className="fin">
          <thead>
            <tr>
              <th scope="col">Financial year</th>
              <th scope="col">Reporting period</th>
              <th scope="col">Filed on</th>
              <th scope="col">Original revenue</th>
              <th scope="col">Unit</th>
              <th scope="col" className="fin__num">
                Revenue (₹ L)
              </th>
              <th scope="col">Original profit</th>
              <th scope="col" className="fin__num">
                Profit (₹ L)
              </th>
              <th scope="col" className="fin__num">
                Margin
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <YearRows
                key={row.financialYear}
                row={row}
                expanded={expanded.has(row.financialYear)}
                onToggle={() => toggle(row.financialYear)}
              />
            ))}
          </tbody>
        </table>
      </ScrollableTable>

      <div className="cards">
        {visible.map((row) => (
          <YearCard key={row.financialYear} row={row} />
        ))}
      </div>

      <ShowMore
        shown={YEAR_LIMIT}
        total={years.length}
        noun="financial years"
        position="latest"
        expanded={showAllYears}
        onToggle={() => setShowAllYears((v) => !v)}
      />
    </Card>
  );
}

/* ------------------------------------------------------------------ */

/**
 * Keeps a wide table scrolling inside its own box.
 *
 * The table is wider than the card on purpose — ten columns of figures do
 * not compress usefully — so the overflow is contained here rather than
 * allowed to widen the page. Without a cue the last column simply looks cut
 * off, so an edge shadow appears on whichever side has more content, and
 * the box is focusable so it can be scrolled from the keyboard.
 */
function ScrollableTable({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdges({ start: el.scrollLeft > 1, end: max > 1 && el.scrollLeft < max - 1 });
  }, []);

  useEffect(() => {
    measure();
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, children]);

  const scrollable = edges.start || edges.end;

  return (
    <>
      <div className="tableframe">
        <div
          className="tablewrap"
          ref={ref}
          onScroll={measure}
          tabIndex={0}
          role="region"
          aria-label="Year-wise financial records, scrollable sideways"
        >
          {children}
        </div>
        <span
          className={`tableframe__edge tableframe__edge--start ${
            edges.start ? 'tableframe__edge--on' : ''
          }`}
          aria-hidden
        />
        <span
          className={`tableframe__edge tableframe__edge--end ${
            edges.end ? 'tableframe__edge--on' : ''
          }`}
          aria-hidden
        />
      </div>
      {scrollable && (
        <p className="tableframe__hint">
          This table is wider than the space available — scroll it sideways to reach the remaining
          columns.
        </p>
      )}
    </>
  );
}

function YearRows({
  row,
  expanded,
  onToggle,
}: {
  row: FinancialYearRow;
  expanded: boolean;
  onToggle: () => void;
}) {
  const period = fyPeriod(row.financialYear) ?? '—';

  if (row.status === 'no-filing') {
    return (
      <tr className="fin__row--gap">
        <td className="fin__fy">FY {row.financialYear}</td>
        <td>{period}</td>
        <td colSpan={7}>No Accounts filing is present in this dataset for this year.</td>
        <td>
          <Pill tone="warn">No filing</Pill>
        </td>
      </tr>
    );
  }

  if (row.status === 'conflicted') {
    return (
      <>
        <tr className="fin__row--conflict">
          <td className="fin__fy">FY {row.financialYear}</td>
          <td>{period}</td>
          <td colSpan={7}>
            {row.conflicting.length} filings disagree and none is marked as a revision, so no single
            figure is shown. All versions are listed below.
          </td>
          <td>
            <Pill tone="neg">Unresolved</Pill>
          </td>
        </tr>
        {row.conflicting.map((c) => (
          <DetailRow key={c.rowKey} filing={c} label="Version" />
        ))}
      </>
    );
  }

  const eff = row.effective!;

  return (
    <>
      <tr>
        <td className="fin__fy">FY {row.financialYear}</td>
        <td className="muted">{period}</td>
        <td className="num">{eff.filed.ok ? formatIsoDate(eff.filed.iso) : '—'}</td>
        <td className="num">{formatOriginal(eff.revenue)}</td>
        <td className="muted">{eff.revenue.rawUnitLabel ?? '—'}</td>
        <td className="fin__num">
          <strong>{formatLakh(eff.revenue.lakh)}</strong>
        </td>
        <td className="num">{formatOriginal(eff.profit)}</td>
        <td
          className={`fin__num ${
            eff.profit.lakh == null ? '' : eff.profit.lakh < 0 ? 'neg' : 'pos'
          }`}
        >
          <strong>{formatSignedLakh(eff.profit.lakh)}</strong>
        </td>
        <td className={`fin__num ${row.marginPct != null && row.marginPct < 0 ? 'neg' : ''}`}>
          {formatPercent(row.marginPct, 2)}
        </td>
        <td>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
            {row.status === 'revised' ? <Pill tone="accent">Revised</Pill> : <Pill>Reported</Pill>}
            {row.unitSuspect && <Pill tone="warn">Unit suspect</Pill>}
            {eff.revenue.overridden && <Pill tone="info">Hypothetical</Pill>}
            {row.superseded.length > 0 && (
              <button className="fin__disclose" onClick={onToggle} aria-expanded={expanded}>
                {expanded ? 'Hide' : 'Show'} original
              </button>
            )}
          </div>
        </td>
      </tr>
      {expanded && row.superseded.map((s) => <DetailRow key={s.rowKey} filing={s} label="Superseded" />)}
    </>
  );
}

function DetailRow({ filing, label }: { filing: AccountsFiling; label: string }) {
  const strike = label === 'Superseded';
  return (
    <tr className="fin__row--sub">
      <td />
      <td colSpan={2}>
        <span className="ref">{filing.id || 'no id'}</span>{' '}
        {filing.filed.ok ? formatIsoDate(filing.filed.iso) : 'date unusable'}
      </td>
      <td className={`num ${strike ? 'fin__strike' : ''}`}>{formatOriginal(filing.revenue)}</td>
      <td>{filing.revenue.rawUnitLabel ?? '—'}</td>
      <td className={`fin__num ${strike ? 'fin__strike' : ''}`}>{formatLakh(filing.revenue.lakh)}</td>
      <td className={`num ${strike ? 'fin__strike' : ''}`}>{formatOriginal(filing.profit)}</td>
      <td className={`fin__num ${strike ? 'fin__strike' : ''}`}>
        {formatSignedLakh(filing.profit.lakh)}
      </td>
      <td />
      <td>{label}</td>
    </tr>
  );
}

/* ------------------------------------------------------------------ */

function YearCard({ row }: { row: FinancialYearRow }) {
  const eff = row.effective;

  return (
    <div
      className={`fincard ${row.status === 'no-filing' ? 'fincard--gap' : ''} ${
        row.status === 'conflicted' ? 'fincard--conflict' : ''
      }`}
    >
      <div className="fincard__head">
        <span className="fincard__fy">FY {row.financialYear}</span>
        {row.status === 'no-filing' && <Pill tone="warn">No filing</Pill>}
        {row.status === 'conflicted' && <Pill tone="neg">Unresolved</Pill>}
        {row.status === 'revised' && <Pill tone="accent">Revised</Pill>}
        {row.unitSuspect && <Pill tone="warn">Unit suspect</Pill>}
      </div>

      {row.status === 'no-filing' ? (
        <p className="muted" style={{ fontSize: 13 }}>
          No Accounts filing is present in this dataset for this year.
        </p>
      ) : row.status === 'conflicted' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          <p style={{ fontSize: 13 }}>
            {row.conflicting.length} filings disagree and none is marked as a revision.
          </p>
          {row.conflicting.map((c) => (
            <div key={c.rowKey} style={{ fontSize: 12.6 }}>
              <span className="ref">{c.id || 'no id'}</span> — revenue {formatOriginal(c.revenue)},
              profit {formatOriginal(c.profit)}
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="fincard__grid">
            <div>
              <div className="fincard__k">Revenue</div>
              <div className="fincard__v">
                <strong>{formatLakh(eff!.revenue.lakh)}</strong>
              </div>
              <div className="muted" style={{ fontSize: 11.8 }}>
                filed as {formatOriginal(eff!.revenue)}
              </div>
            </div>
            <div>
              <div className="fincard__k">Profit</div>
              <div
                className={`fincard__v ${
                  eff!.profit.lakh == null ? '' : eff!.profit.lakh < 0 ? 'neg' : 'pos'
                }`}
              >
                <strong>{formatSignedLakh(eff!.profit.lakh)}</strong>
              </div>
              <div className="muted" style={{ fontSize: 11.8 }}>
                filed as {formatOriginal(eff!.profit)}
              </div>
            </div>
            <div>
              <div className="fincard__k">Margin</div>
              <div className="fincard__v">{formatPercent(row.marginPct, 2)}</div>
            </div>
            <div>
              <div className="fincard__k">Filed on</div>
              <div className="fincard__v">
                {eff!.filed.ok ? formatIsoDate(eff!.filed.iso) : '—'}
              </div>
            </div>
          </div>

          {row.superseded.length > 0 && (
            <details style={{ marginTop: 11, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
              <summary className="fin__disclose" style={{ marginBottom: 6 }}>
                Show original figures
              </summary>
              {row.superseded.map((s) => (
                <div key={s.rowKey} style={{ fontSize: 12.6 }} className="muted">
                  <span className="ref">{s.id || 'no id'}</span> — revenue{' '}
                  {formatOriginal(s.revenue)}, profit {formatOriginal(s.profit)}
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </div>
  );
}
