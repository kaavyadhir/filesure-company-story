import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import type { Issue } from '../domain/types';
import { Card } from './Primitives';

export function EmptyState({
  issues,
  onReset,
  onOpenSource,
}: {
  issues: ReadonlyArray<Issue>;
  onReset: () => void;
  onOpenSource: () => void;
}) {
  const blocking = issues.filter((i) => i.severity === 'high');

  return (
    <Card>
      <div className="empty">
        <div className="empty__icon" aria-hidden>
          ◍
        </div>
        <h2 className="empty__title">Nothing to show yet</h2>
        <p className="empty__text">
          {blocking.length > 0
            ? blocking[0]!.detail
            : 'This dataset contains no filings that could be read, so there is no story to tell.'}
        </p>
        <div style={{ display: 'flex', gap: 9, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="btn btn--primary btn--sm" onClick={onOpenSource}>
            Load a dataset
          </button>
          <button className="btn btn--sm" onClick={onReset}>
            Use the bundled sample
          </button>
        </div>
      </div>
    </Card>
  );
}

type BoundaryState = { error: Error | null };

/**
 * Keeps a rendering fault in one panel from taking the page down. The
 * pipeline is pure and well covered, but a chart library running against an
 * unfamiliar dataset is exactly where a surprise would come from.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; label: string }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // eslint-disable-next-line no-console
    console.error(`[${this.props.label}]`, error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <Card title={this.props.label}>
          <p style={{ fontSize: 13.5, marginBottom: 10 }}>
            This section could not be displayed. The rest of the page is unaffected, and no data has
            been changed.
          </p>
          <p className="muted" style={{ fontSize: 12.5, fontFamily: 'var(--mono)' }}>
            {this.state.error.message}
          </p>
          <div style={{ marginTop: 12 }}>
            <button className="btn btn--sm" onClick={() => this.setState({ error: null })}>
              Try again
            </button>
          </div>
        </Card>
      );
    }
    return this.props.children;
  }
}
