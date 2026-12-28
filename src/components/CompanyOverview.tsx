import { formatIsoDate } from '../domain/parseDate';
import type { CompanyOverview as Overview, FinancialYearRow } from '../domain/types';
import { formatLakhWithCrore, formatPercent, formatRupees, formatSignedLakh } from '../domain/units';
import { fyPeriod } from '../domain/financialYear';
import { shortName } from '../domain/buildTimeline';
import { Card, Pill } from './Primitives';

/**
 * Identity on the left, the most recent reported figures on the right.
 *
 * The metric tiles name the financial year they come from and, separately,
 * the date that filing arrived. Those are different facts and the layout
 * keeps them apart.
 */
export function CompanyOverview({
  overview,
  years,
}: {
  overview: Overview;
  years: ReadonlyArray<FinancialYearRow>;
}) {
  const latest = [...years].reverse().find((y) => y.effective !== null);
  const previous = latest
    ? [...years]
        .reverse()
        .filter((y) => y.effective !== null)
        .find((y) => y.financialYear !== latest.financialYear)
    : undefined;

  const revenueChange =
    latest?.effective?.revenue.lakh != null && previous?.effective?.revenue.lakh != null
      ? (latest.effective.revenue.lakh / previous.effective.revenue.lakh - 1) * 100
      : null;

  /**
   * A percentage change computed across a year whose scale is in doubt is
   * arithmetically correct and practically meaningless, so it is labelled
   * rather than presented as a headline figure.
   */
  const changeIsUnreliable = Boolean(latest?.unitSuspect || previous?.unitSuspect);

  const lastBoardChange = overview.lastBoardChangeOn
    ? formatIsoDate(overview.lastBoardChangeOn)
    : null;

  const gapBetween =
    latest && previous
      ? years.some(
          (y) =>
            y.status === 'no-filing' &&
            (y.startYear ?? 0) > (previous.startYear ?? -Infinity) &&
            (y.startYear ?? 0) < (latest.startYear ?? Infinity),
        )
      : false;

  return (
    <div className="overview">
      <Card>
        <p className="section-label">Company</p>
        <h1 className="identity__name">{overview.name ?? 'Company name not in dataset'}</h1>
        <p className="identity__meta">
          {overview.totalRecords} unique filing{overview.totalRecords === 1 ? '' : 's'}
          {overview.sourceRecordCount !== overview.totalRecords && (
            <>
              {' '}from {overview.sourceRecordCount} records in the file
              {overview.duplicatesRemoved > 0 &&
                ` (${overview.duplicatesRemoved} exact duplicate${
                  overview.duplicatesRemoved === 1 ? '' : 's'
                } collapsed`}
              {overview.duplicatesRemoved > 0 && overview.unreadableRecords > 0 && ', '}
              {overview.unreadableRecords > 0 &&
                `${overview.duplicatesRemoved > 0 ? '' : '('}${overview.unreadableRecords} unreadable`}
              {(overview.duplicatesRemoved > 0 || overview.unreadableRecords > 0) && ')'}
            </>
          )}
          {overview.latestFilingDate && ` · most recent ${formatIsoDate(overview.latestFilingDate)}`}
        </p>

        <div className="identity__rows">
          {overview.incorporatedOn && (
            <Row k="Incorporated">{formatIsoDate(overview.incorporatedOn)}</Row>
          )}
          {overview.incorporationCapitalInr !== null && (
            <Row k="Capital at start">
              <span className="num">{formatRupees(overview.incorporationCapitalInr)}</span>
            </Row>
          )}
          {overview.currentDirectors.length > 0 && (
            <Row k="Latest recorded directors">
              {namesFor(overview.currentDirectors)}
              {lastBoardChange && (
                <span className="muted"> (as at the last change filed, {lastBoardChange})</span>
              )}
            </Row>
          )}
          {overview.foundingDirectors.length > 0 && (
            <Row k="Founding board">{namesFor(overview.foundingDirectors)}</Row>
          )}
          {overview.latestShareholders && (
            <Row k="Shareholders">
              <span className="num">{overview.latestShareholders.count}</span>{' '}
              <span className="muted">
                (as reported for FY {overview.latestShareholders.financialYear})
              </span>
            </Row>
          )}
          {overview.firstFinancialYear && overview.latestFinancialYear && (
            <Row k="Years covered">
              FY {overview.firstFinancialYear} to FY {overview.latestFinancialYear}
            </Row>
          )}
        </div>
      </Card>

      <div className="metrics">
        <Metric
          label="Revenue"
          value={formatLakhWithCrore(latest?.effective?.revenue.lakh ?? null)}
          sub={
            latest
              ? `FY ${latest.financialYear}${fyPeriod(latest.financialYear) ? ` · ${fyPeriod(latest.financialYear)}` : ''}`
              : 'No reported year'
          }
          flag={latest?.unitSuspect ? 'Unit suspect' : latest?.effective?.revenue.overridden ? 'Hypothetical' : null}
        />
        <Metric
          label="Profit"
          value={formatSignedLakh(latest?.effective?.profit.lakh ?? null)}
          sub={
            latest?.effective?.profit.lakh != null
              ? latest.effective.profit.lakh < 0
                ? 'A loss for this year'
                : 'Before or after tax is not stated'
              : 'Not reported'
          }
          tone={
            latest?.effective?.profit.lakh == null
              ? undefined
              : latest.effective.profit.lakh < 0
                ? 'neg'
                : 'pos'
          }
        />
        <Metric label="Margin" value={formatPercent(latest?.marginPct ?? null, 1)} sub="Profit ÷ revenue" />
        <Metric
          label="Change in revenue"
          value={revenueChange === null ? '—' : formatPercent(revenueChange, 1)}
          sub={
            previous && latest
              ? [
                  `FY ${previous.financialYear} → FY ${latest.financialYear}`,
                  gapBetween ? 'skipping a year with no filing' : null,
                  changeIsUnreliable ? 'one of these years has a suspected unit problem' : null,
                ]
                  .filter(Boolean)
                  .join(', ')
              : 'Needs two reported years'
          }
          tone={
            changeIsUnreliable || revenueChange === null
              ? undefined
              : revenueChange < 0
                ? 'neg'
                : 'pos'
          }
          flag={changeIsUnreliable ? 'Unreliable' : null}
          small
        />
        <Metric
          label="Filed on"
          value={
            latest?.effective?.filed.ok ? formatIsoDate(latest.effective.filed.iso) : '—'
          }
          sub="Date the paperwork arrived, not the period it covers"
          small
        />
        <Metric
          label="Years with no filing"
          value={String(years.filter((y) => y.status === 'no-filing').length)}
          sub="Absent from this dataset"
          small
          tone={years.some((y) => y.status === 'no-filing') ? 'warn' : undefined}
        />
      </div>
    </div>
  );
}

/**
 * Names for a summary line: at most a handful, each trimmed. A board of two
 * hundred, or one name thousands of characters long, must not turn a
 * one-line fact into a page.
 */
const MAX_NAMES = 8;

function namesFor(names: ReadonlyArray<string>): string {
  const shown = names.slice(0, MAX_NAMES).map(shortName).join(', ');
  const rest = names.length - Math.min(names.length, MAX_NAMES);
  return rest > 0 ? `${shown} and ${rest} other${rest === 1 ? '' : 's'}` : shown;
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="identity__row">
      <span className="identity__key">{k}</span>
      <span className="identity__val">{children}</span>
    </div>
  );
}

function Metric({
  label,
  value,
  sub,
  tone,
  flag,
  small,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: 'pos' | 'neg' | 'warn';
  flag?: string | null;
  small?: boolean;
}) {
  return (
    <div className="metric">
      <div className="metric__label">
        {label}
        {flag && <Pill tone="warn">{flag}</Pill>}
      </div>
      <div
        className={`metric__value num ${small ? 'metric__value--sm' : ''} ${
          tone === 'pos' ? 'pos' : tone === 'neg' ? 'neg' : ''
        }`}
      >
        {value}
      </div>
      <div className="metric__sub">{sub}</div>
    </div>
  );
}
