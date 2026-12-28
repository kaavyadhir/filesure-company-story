import { useMemo, useState } from 'react';
import { formatFiledDate } from '../domain/buildTimeline';
import { fyPeriod } from '../domain/financialYear';
import type { Issue, IssueCode, TimelineEntry } from '../domain/types';
import { Card, Pill, ShowMore } from './Primitives';

/**
 * Filings in the order they were submitted, grouped by the calendar year of
 * filing.
 *
 * The distinction the whole dashboard rests on is visible here: an entry's
 * position comes from its filing date, while the period it reports on is
 * shown separately underneath. A filing from October 2019 covering FY2018-19
 * sits in 2019 and says so.
 */
/** Entries rendered before the list is capped. */
const TIMELINE_LIMIT = 120;

export function Timeline({
  entries,
  issues,
}: {
  entries: ReadonlyArray<TimelineEntry>;
  issues: ReadonlyArray<Issue>;
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = useMemo(
    () => (expanded ? entries : entries.slice(0, TIMELINE_LIMIT)),
    [entries, expanded],
  );
  const grouped = useMemo(() => groupByYear(visible), [visible]);
  const byCode = useMemo(() => {
    const map = new Map<IssueCode, Issue>();
    for (const i of issues) if (!map.has(i.code)) map.set(i.code, i);
    return map;
  }, [issues]);

  if (entries.length === 0) {
    return (
      <Card title="Filing timeline">
        <p className="muted" style={{ fontSize: 13.5 }}>
          No filing in this dataset carries a usable date, so no timeline can be drawn.
        </p>
      </Card>
    );
  }

  return (
    <Card
      title="Filing timeline"
      hint="Grouped by the year each document was filed. Reporting periods are shown separately."
    >
      <div className="tl">
        {grouped.map(([year, items]) => (
          <div className="tl__year" key={year}>
            <div className="tl__yearlabel">
              <span className="num">{year}</span>
            </div>
            <div className="tl__track">
              {items.map((entry) => {
                const flagged = entry.issueCodes.some((c) => NOTABLE.has(c));
                return (
                  <article
                    key={entry.rowKey}
                    className={`tl__item ${flagged ? 'tl__item--flagged' : ''} ${
                      entry.filing.kind === 'periodic' ? 'tl__item--periodic' : ''
                    }`}
                  >
                    <div className="tl__meta">
                      <span className="tl__date num">{formatFiledDate(entry.filing)}</span>
                      <Pill tone={entry.filing.kind === 'periodic' ? 'accent' : 'neutral'}>
                        {entry.filing.form === 'Other'
                          ? entry.filing.declaredForm
                          : entry.filing.form}
                      </Pill>
                      {entry.filing.id && <span className="ref">{entry.filing.id}</span>}
                    </div>

                    <p className="tl__summary">{entry.summary}</p>

                    {entry.coversFinancialYear && (
                      <div className="tl__covers">
                        Reports on FY {entry.coversFinancialYear}
                        {fyPeriod(entry.coversFinancialYear)
                          ? ` · ${fyPeriod(entry.coversFinancialYear)}`
                          : ''}
                      </div>
                    )}

                    {entry.issueCodes
                      .filter((c) => NOTABLE.has(c))
                      .map((code) => {
                        const issue = byCode.get(code);
                        if (!issue) return null;
                        return (
                          <p className="tl__warn" key={code}>
                            <span aria-hidden>▲</span>
                            <span>
                              {issue.title}
                              {!issue.confirmed && ' (suspected)'}
                            </span>
                          </p>
                        );
                      })}
                  </article>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <ShowMore
        shown={TIMELINE_LIMIT}
        total={entries.length}
        noun="filings"
        expanded={expanded}
        onToggle={() => setExpanded((v) => !v)}
      />
    </Card>
  );
}

/** Codes worth surfacing inline. Low-level format notes stay in the panel. */
const NOTABLE = new Set<IssueCode>([
  'SEQUENCE_ANOMALY',
  'UNIT_SUSPECT',
  'CONFLICTING_ACCOUNTS',
  'AMENDED_FILING',
  'FILING_LAG_OUTLIER',
  'UNKNOWN_UNIT',
  'WRONG_TYPE',
  'INVALID_DATE',
]);

function groupByYear(
  entries: ReadonlyArray<TimelineEntry>,
): Array<[number, TimelineEntry[]]> {
  const map = new Map<number, TimelineEntry[]>();
  for (const e of entries) {
    if (e.filedYear === null) continue;
    const list = map.get(e.filedYear);
    if (list) list.push(e);
    else map.set(e.filedYear, [e]);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
}
