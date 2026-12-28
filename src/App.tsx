import { useCallback, useRef, useState } from 'react';
import { CompanyOverview } from './components/CompanyOverview';
import { DataQualityPanel, QualityStrip } from './components/DataQualityPanel';
import { DataSourcePanel } from './components/DataSourcePanel';
import { FinancialCharts } from './components/FinancialCharts';
import { FinancialTable } from './components/FinancialTable';
import { StoryCard } from './components/StoryCard';
import { EmptyState, ErrorBoundary } from './components/States';
import { Timeline } from './components/Timeline';
import { UnitOverrideBanner } from './components/UnitOverrideBanner';
import { useFilings } from './hooks/useFilings';

export default function App() {
  const { result, source, overrides, loadError, setOverride, loadData, setLoadError, reset } =
    useFilings();
  const [sourceOpen, setSourceOpen] = useState(false);
  const qualityRef = useRef<HTMLDivElement>(null);

  const jumpToQuality = useCallback(() => {
    qualityRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const { overview, years, timeline, story, issues, empty } = result;

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar__inner">
          <div className="brand">
            <span className="brand__mark" aria-hidden>
              FS
            </span>
            <span className="brand__text">
              <span className="brand__name">Filings Story</span>
              <span className="brand__sub">
                {overview.name ?? 'No company name in this dataset'}
              </span>
            </span>
          </div>
          <div className="topbar__spacer" />
          <button
            className="btn btn--sm"
            onClick={() => setSourceOpen((v) => !v)}
            aria-expanded={sourceOpen}
          >
            {sourceOpen ? 'Hide dataset options' : 'Change dataset'}
          </button>
        </div>
      </header>

      <main className="main">
        {sourceOpen && (
          <DataSourcePanel
            activeLabel={source.label}
            isOriginal={source.kind === 'original'}
            loadError={loadError}
            onLoad={loadData}
            onError={setLoadError}
            onReset={reset}
            onClose={() => setSourceOpen(false)}
          />
        )}

        {/* The source file's own note about itself, shown where it cannot be
            missed rather than only in the footer. */}
        {overview.datasetNote && (
          <div className="notice" role="note">
            <span className="notice__icon" aria-hidden>
              i
            </span>
            <span className="notice__text">
              <span className="notice__label">A note from the dataset: </span>
              {overview.datasetNote}
            </span>
          </div>
        )}

        {empty ? (
          <EmptyState
            issues={issues}
            onReset={reset}
            onOpenSource={() => setSourceOpen(true)}
          />
        ) : (
          <>
            <ErrorBoundary label="Company overview">
              <CompanyOverview overview={overview} years={years} />
            </ErrorBoundary>

            <ErrorBoundary label="The story in a minute">
              <StoryCard story={story} />
            </ErrorBoundary>

            <QualityStrip issues={issues} onJump={jumpToQuality} />

            <ErrorBoundary label="Unit warning">
              <UnitOverrideBanner
                issues={issues}
                years={years}
                overrides={overrides}
                onChange={setOverride}
              />
            </ErrorBoundary>

            <ErrorBoundary label="Revenue and profit">
              <FinancialCharts years={years} />
            </ErrorBoundary>

            <ErrorBoundary label="Year-wise financial records">
              <FinancialTable years={years} />
            </ErrorBoundary>

            <ErrorBoundary label="Filing timeline">
              <Timeline entries={timeline} issues={issues} />
            </ErrorBoundary>

            <div ref={qualityRef}>
              <ErrorBoundary label="Data quality findings">
                <DataQualityPanel issues={issues} />
              </ErrorBoundary>
            </div>
          </>
        )}
      </main>

      <footer className="footer">
        <div className="footer__inner">
          <span>
            Figures are normalised to lakhs for comparison. Original values and units are shown
            beside them throughout. The source file is never modified.
          </span>
          {overview.datasetNote && <span>{overview.datasetNote}</span>}
          <span>
            This dashboard reports what the filings say. It makes no legal or financial judgement.
          </span>
        </div>
      </footer>
    </div>
  );
}
