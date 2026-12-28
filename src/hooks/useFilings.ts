import { useCallback, useMemo, useState } from 'react';
import originalData from '../data/filings.json';
import { runPipeline } from '../domain/pipeline';
import type { Issue, PipelineResult, Unit, UnitOverrides } from '../domain/types';

export type DataSource = {
  kind: 'original' | 'custom';
  label: string;
  data: unknown;
};

const ORIGINAL: DataSource = {
  kind: 'original',
  label: 'Bundled sample dataset',
  data: originalData,
};

export type UseFilings = {
  result: PipelineResult;
  source: DataSource;
  overrides: UnitOverrides;
  loadError: Issue | null;
  setOverride: (financialYear: string, unit: Unit | null) => void;
  loadData: (data: unknown, label: string) => void;
  setLoadError: (issue: Issue | null) => void;
  reset: () => void;
};

/**
 * Holds the two pieces of state the dashboard actually has: which dataset is
 * loaded, and which years the reader has chosen to reinterpret. Everything
 * else is derived by the pipeline, which is pure, so a plain useMemo is
 * enough and no state library is needed.
 */
export function useFilings(): UseFilings {
  const [source, setSource] = useState<DataSource>(ORIGINAL);
  const [overrides, setOverrides] = useState<UnitOverrides>({});
  const [loadError, setLoadError] = useState<Issue | null>(null);

  const result = useMemo(() => runPipeline(source.data, overrides), [source, overrides]);

  const setOverride = useCallback((financialYear: string, unit: Unit | null) => {
    setOverrides((prev) => {
      const next = { ...prev };
      if (unit === null) delete next[financialYear];
      else next[financialYear] = unit;
      return next;
    });
  }, []);

  const loadData = useCallback((data: unknown, label: string) => {
    // A new dataset invalidates any year-level reinterpretation, which was
    // a judgement about the previous file's figures.
    setOverrides({});
    setLoadError(null);
    setSource({ kind: 'custom', label, data });
  }, []);

  const reset = useCallback(() => {
    setOverrides({});
    setLoadError(null);
    setSource(ORIGINAL);
  }, []);

  return { result, source, overrides, loadError, setOverride, loadData, setLoadError, reset };
}
