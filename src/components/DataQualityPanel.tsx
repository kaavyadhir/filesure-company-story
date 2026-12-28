import { useState } from 'react';
import type { Issue, Severity } from '../domain/types';
import { Card, Pill, ShowMore } from './Primitives';
import type { PillTone } from './Primitives';

/**
 * Every problem the pipeline found, split by how certain it is.
 *
 * The split is the point. A confirmed issue is provable from the file; a
 * suspected one is an inference a reader is free to reject. Mixing the two
 * would make the confident ones less trustworthy and the speculative ones
 * more so.
 */

const SEVERITY_LABEL: Record<Severity, string> = {
  high: 'Needs attention',
  medium: 'Worth knowing',
  low: 'Minor',
  info: 'Note',
};

const SEVERITY_TONE: Record<Severity, PillTone> = {
  high: 'neg',
  medium: 'warn',
  low: 'neutral',
  info: 'info',
};

export function QualityStrip({
  issues,
  onJump,
}: {
  issues: ReadonlyArray<Issue>;
  onJump: () => void;
}) {
  // Transformations are things this application did, not problems with the
  // data, so they are never counted as findings.
  const findings = issues.filter((i) => i.kind !== 'transformation');
  const transformations = issues.length - findings.length;
  const confirmed = findings.filter((i) => i.confirmed).length;
  const suspected = findings.length - confirmed;
  const high = findings.filter((i) => i.severity === 'high').length;

  if (findings.length === 0) {
    return (
      <div className="strip strip--clean">
        <Pill tone="pos">Clean</Pill>
        <span className="strip__text">
          No duplicates, gaps or conflicting filings were found in this dataset.
          {transformations > 0 &&
            ` ${transformations} processing step${
              transformations === 1 ? ' was' : 's were'
            } applied to make the figures comparable.`}
        </span>
        {transformations > 0 && (
          <button className="btn btn--sm" onClick={onJump}>
            See what was done
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={`strip ${high > 0 ? 'strip--alert' : ''}`}>
      <Pill tone={high > 0 ? 'neg' : 'warn'}>
        {findings.length} finding{findings.length === 1 ? '' : 's'}
      </Pill>
      <span className="strip__text">
        <strong>{confirmed} confirmed</strong> {confirmed === 1 ? 'issue' : 'issues'} provable from
        the file
        {suspected > 0 && (
          <>
            {' '}
            and <strong>{suspected} suspected</strong>{' '}
            {suspected === 1 ? 'anomaly' : 'anomalies'} that need a human judgement
          </>
        )}
        . Nothing has been corrected in the source data
        {transformations > 0 &&
          `, though ${transformations} processing step${
            transformations === 1 ? ' was' : 's were'
          } applied to make the figures comparable`}
        .
      </span>
      <button className="btn btn--sm" onClick={onJump}>
        See all findings
      </button>
    </div>
  );
}

export function DataQualityPanel({ issues }: { issues: ReadonlyArray<Issue> }) {
  const findings = issues.filter((i) => i.kind !== 'transformation');
  const transformations = issues.filter((i) => i.kind === 'transformation');
  const confirmed = findings.filter((i) => i.confirmed);
  const suspected = findings.filter((i) => !i.confirmed);

  return (
    <Card
      id="data-quality"
      title="Data quality findings"
      hint="Open any entry to see what was found and exactly what this dashboard did about it. Problems with the data are listed separately from steps this dashboard applied."
    >
      {issues.length === 0 && (
        <p className="muted" style={{ fontSize: 13.5 }}>
          Nothing to report. Every record parsed cleanly and no year is missing, duplicated or
          contradicted.
        </p>
      )}

      {confirmed.length > 0 && (
        <div className="quality__group">
          <div className="quality__group-head">
            <Pill tone="neg">Confirmed · {confirmed.length}</Pill>
            <span className="quality__group-note">
              Provable from the file itself. These are facts about the data, not opinions.
            </span>
          </div>
          <IssueList issues={confirmed} noun="confirmed findings" />
        </div>
      )}

      {suspected.length > 0 && (
        <div className="quality__group">
          <div className="quality__group-head">
            <Pill tone="warn">Suspected · {suspected.length}</Pill>
            <span className="quality__group-note">
              Inferences from the shape of the data. Each one could reasonably be rejected, so
              nothing has been changed on their account.
            </span>
          </div>
          <IssueList issues={suspected} noun="suspected anomalies" />
        </div>
      )}

      {transformations.length > 0 && (
        <div className="quality__group">
          <div className="quality__group-head">
            <Pill tone="info">Processing applied · {transformations.length}</Pill>
            <span className="quality__group-note">
              Steps this dashboard took to make the filings comparable. These are not faults in the
              data, and no value was altered.
            </span>
          </div>
          <IssueList issues={transformations} noun="processing steps" />
        </div>
      )}
    </Card>
  );
}

/** Findings per group before the list is capped. */
const GROUP_LIMIT = 25;

function IssueList({ issues, noun }: { issues: ReadonlyArray<Issue>; noun: string }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? issues : issues.slice(0, GROUP_LIMIT);
  return (
    <>
      {visible.map((issue, i) => (
        <IssueRow key={`${issue.code}-${i}`} issue={issue} />
      ))}
      <ShowMore
        shown={GROUP_LIMIT}
        total={issues.length}
        noun={noun}
        expanded={expanded}
        onToggle={() => setExpanded((v) => !v)}
      />
    </>
  );
}

function IssueRow({ issue }: { issue: Issue }) {
  return (
    <details className="issue">
      <summary className="issue__summary">
        <span className={`issue__bar issue__bar--${issue.severity}`} aria-hidden />
        <span className="issue__head">
          <span className="issue__title">{issue.title}</span>
          <span className="issue__tags">
            <Pill tone={SEVERITY_TONE[issue.severity]}>{SEVERITY_LABEL[issue.severity]}</Pill>
            <Pill
              tone={
                issue.kind === 'transformation' ? 'info' : issue.confirmed ? 'neutral' : 'warn'
              }
            >
              {issue.kind === 'transformation'
                ? 'Processing step'
                : issue.confirmed
                  ? 'Confirmed'
                  : 'Suspected'}
            </Pill>
            {issue.affected.slice(0, 4).map((a) => (
              <span className="ref" key={a}>
                {a}
              </span>
            ))}
            {issue.affected.length > 4 && (
              <span className="muted" style={{ fontSize: 11.5 }}>
                +{issue.affected.length - 4} more
              </span>
            )}
          </span>
        </span>
        <span className="issue__chev" aria-hidden>
          ▶
        </span>
      </summary>

      <div className="issue__detail">
        <div>
          <p className="issue__block-label">
            {issue.kind === 'transformation' ? 'What this involves' : 'What was found'}
          </p>
          <p className="issue__text">{issue.detail}</p>
        </div>
        <div className="issue__resolution">
          <p className="issue__block-label">How it is handled</p>
          <p className="issue__text">{issue.resolution}</p>
        </div>
      </div>
    </details>
  );
}
