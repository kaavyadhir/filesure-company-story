import { useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { runPipelineOnText } from '../domain/pipeline';
import type { Issue } from '../domain/types';
import { Card } from './Primitives';

/**
 * Loading a different dataset: a file, pasted text, or back to the bundled
 * sample.
 *
 * A bad paste never clears what is on screen. The current dataset stays
 * loaded and the error is shown next to the input, so a typo does not cost
 * the reader their place.
 */

const MAX_BYTES = 12 * 1024 * 1024;

export function DataSourcePanel({
  activeLabel,
  isOriginal,
  loadError,
  onLoad,
  onError,
  onReset,
  onClose,
}: {
  activeLabel: string;
  isOriginal: boolean;
  loadError: Issue | null;
  onLoad: (data: unknown, label: string) => void;
  onError: (issue: Issue | null) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'file' | 'paste'>('file');
  const [text, setText] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const accept = (raw: string, label: string) => {
    const outcome = runPipelineOnText(raw);
    if ('parseError' in outcome) {
      onError(outcome.parseError);
      return;
    }
    onLoad(JSON.parse(raw), label);
    setText('');
    onClose();
  };

  const readFile = (file: File) => {
    if (file.size > MAX_BYTES) {
      onError({
        code: 'INVALID_JSON',
        kind: 'finding',
        severity: 'high',
        confirmed: true,
        title: 'That file is too large',
        detail: `${file.name} is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${
          MAX_BYTES / 1024 / 1024
        } MB.`,
        resolution: 'The dataset currently loaded has been kept.',
        affected: [],
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => accept(String(reader.result ?? ''), file.name);
    reader.onerror = () =>
      onError({
        code: 'INVALID_JSON',
        kind: 'finding',
        severity: 'high',
        confirmed: true,
        title: 'That file could not be read',
        detail: `The browser could not read ${file.name}.`,
        resolution: 'The dataset currently loaded has been kept.',
        affected: [],
      });
    reader.readAsText(file);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) readFile(file);
  };

  return (
    <Card
      title="Dataset"
      hint="Load a different filings file, or go back to the bundled sample."
      action={
        <button className="btn btn--sm" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="source">
        <p className="source__active">
          Currently showing: <strong>{activeLabel}</strong>
        </p>

        <div className="source__tabs" role="tablist" aria-label="How to load data">
          <button
            className="source__tab"
            role="tab"
            aria-selected={tab === 'file'}
            onClick={() => setTab('file')}
          >
            Upload a file
          </button>
          <button
            className="source__tab"
            role="tab"
            aria-selected={tab === 'paste'}
            onClick={() => setTab('paste')}
          >
            Paste JSON
          </button>
        </div>

        {tab === 'file' ? (
          <div
            className={`source__drop ${dragging ? 'source__drop--over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <p style={{ fontSize: 14, marginBottom: 4 }}>Drop a .json file here</p>
            <p className="muted" style={{ fontSize: 12.5, marginBottom: 13 }}>
              Nothing leaves your browser. The file is read locally.
            </p>
            <button className="btn btn--primary btn--sm" onClick={() => fileInput.current?.click()}>
              Choose a file
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json,text/plain"
              className="visually-hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) readFile(file);
                e.target.value = '';
              }}
            />
          </div>
        ) : (
          <>
            <label className="visually-hidden" htmlFor="paste-json">
              Filings JSON
            </label>
            <textarea
              id="paste-json"
              className="source__textarea"
              value={text}
              placeholder={'{\n  "company": "…",\n  "filings": [ … ]\n}'}
              spellCheck={false}
              onChange={(e) => {
                setText(e.target.value);
                if (loadError) onError(null);
              }}
            />
            <div className="source__row">
              <button
                className="btn btn--primary btn--sm"
                disabled={text.trim() === ''}
                onClick={() => accept(text, 'Pasted JSON')}
              >
                Load this JSON
              </button>
              <button className="btn btn--sm" onClick={() => setText('')} disabled={text === ''}>
                Clear
              </button>
            </div>
          </>
        )}

        {loadError && (
          <div className="source__error" role="alert">
            <strong>{loadError.title}.</strong> {loadError.detail}
            <br />
            {loadError.resolution}
          </div>
        )}

        <div className="source__row">
          <button className="btn btn--sm" onClick={onReset} disabled={isOriginal}>
            Reset to the bundled sample
          </button>
          <span className="muted" style={{ fontSize: 12.3 }}>
            Resetting also clears any alternative unit reading you have switched on.
          </span>
        </div>
      </div>
    </Card>
  );
}
