import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { FinancialTable } from '../components/FinancialTable';
import { DataQualityPanel } from '../components/DataQualityPanel';
import { Timeline } from '../components/Timeline';
import { runPipeline } from '../domain/pipeline';
import source from '../data/filings.json';
import { accounts, dataset } from './fixtures';

describe('the year-wise table', () => {
  it('shows a missing year as having no filing, never as zero', () => {
    const result = runPipeline(
      dataset([
        accounts('M1', '2019-10-20', '2018-19', 100, 10),
        accounts('M2', '2021-10-20', '2020-21', 200, 20),
      ]),
    );
    render(<FinancialTable years={result.years} />);

    const table = screen.getByRole('table');
    const gapRow = within(table).getByText(/No Accounts filing is present/i).closest('tr');
    expect(gapRow).not.toBeNull();
    expect(gapRow!.textContent).toContain('2019-20');
    expect(gapRow!.textContent).not.toMatch(/₹0\.00/);
  });

  it('lists every version of a conflicted year rather than choosing one', () => {
    const result = runPipeline(
      dataset([
        accounts('C1', '2022-10-01', '2021-22', 400, 30),
        accounts('C2', '2022-12-01', '2021-22', 410, 28),
      ]),
    );
    render(<FinancialTable years={result.years} />);

    // The desktop table and the mobile cards both render; CSS decides which
    // is visible, so query inside the table specifically.
    const table = screen.getByRole('table');
    expect(within(table).getByText(/none is marked as a revision/i)).toBeInTheDocument();
    expect(within(table).getAllByText('C1').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('C2').length).toBeGreaterThan(0);
  });

  it('hides the superseded filing until asked, then shows it', async () => {
    const user = userEvent.setup();
    const result = runPipeline(
      dataset([
        accounts('R1', '2022-10-01', '2021-22', 400, 30),
        accounts('R2', '2022-12-01', '2021-22', 410, 28, 'lakhs', 'Revised'),
      ]),
    );
    render(<FinancialTable years={result.years} />);
    const table = screen.getByRole('table');

    expect(within(table).queryByText('R1')).not.toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: /show original/i }));
    expect(within(table).getByText('R1')).toBeInTheDocument();
    expect(within(table).getByText('Superseded')).toBeInTheDocument();
  });
});

describe('the wide table scrolls inside its own box', () => {
  /**
   * The defect: the last column looked cut off with nothing to say the
   * table scrolled. Scrolling worked and never widened the page, but there
   * was no cue and no way to reach it from the keyboard.
   *
   * jsdom reports zero for every layout measurement, so the scrollable case
   * is produced by stubbing the two properties the component reads.
   */
  function withWidths(scrollWidth: number, clientWidth: number, run: () => void) {
    const proto = window.HTMLDivElement.prototype;
    const sw = Object.getOwnPropertyDescriptor(proto, 'scrollWidth');
    const cw = Object.getOwnPropertyDescriptor(proto, 'clientWidth');
    Object.defineProperty(proto, 'scrollWidth', { configurable: true, value: scrollWidth });
    Object.defineProperty(proto, 'clientWidth', { configurable: true, value: clientWidth });
    try {
      run();
    } finally {
      if (sw) Object.defineProperty(proto, 'scrollWidth', sw);
      else delete (proto as unknown as Record<string, unknown>).scrollWidth;
      if (cw) Object.defineProperty(proto, 'clientWidth', cw);
      else delete (proto as unknown as Record<string, unknown>).clientWidth;
    }
  }

  const years = runPipeline(
    dataset([accounts('A', '2019-10-20', '2018-19', 100, 10)]),
  ).years;

  it('exposes the scroll box to the keyboard and to assistive technology', () => {
    render(<FinancialTable years={years} />);
    const region = screen.getByRole('region', { name: /scrollable sideways/i });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveClass('tablewrap');
  });

  it('says the table scrolls when it is wider than its box', () => {
    withWidths(1170, 1084, () => {
      render(<FinancialTable years={years} />);
      expect(screen.getByText(/scroll it sideways to reach the remaining columns/i)).toBeInTheDocument();
      expect(document.querySelector('.tableframe__edge--end.tableframe__edge--on')).not.toBeNull();
      expect(document.querySelector('.tableframe__edge--start.tableframe__edge--on')).toBeNull();
    });
  });

  it('says nothing when the table already fits', () => {
    withWidths(900, 1084, () => {
      render(<FinancialTable years={years} />);
      expect(screen.queryByText(/scroll it sideways/i)).not.toBeInTheDocument();
      expect(document.querySelector('.tableframe__edge--on')).toBeNull();
    });
  });

  it('keeps the table inside the scroll box rather than widening the page', () => {
    render(<FinancialTable years={years} />);
    const region = screen.getByRole('region', { name: /scrollable sideways/i });
    expect(getComputedStyle(region).overflowX).not.toBe('visible');
    // The table is a child of the scrolling box, not a sibling of it.
    expect(region.querySelector('table.fin')).not.toBeNull();
  });
});

describe('the data quality panel', () => {
  it('separates confirmed issues from suspected ones', () => {
    const result = runPipeline(source);
    render(<DataQualityPanel issues={result.issues} />);

    expect(screen.getByText(/^Confirmed · \d+$/)).toBeInTheDocument();
    expect(screen.getByText(/^Suspected · \d+$/)).toBeInTheDocument();
  });

  it('gives every finding a resolution, not only a complaint', () => {
    const result = runPipeline(source);
    render(<DataQualityPanel issues={result.issues} />);
    const headings = screen.getAllByText('How it is handled');
    expect(headings.length).toBe(result.issues.length);
  });
});

describe('capping very long lists', () => {
  const many = {
    company: 'Many Filings Limited',
    filings: Array.from({ length: 400 }, (_, i) => ({
      id: `M${i}`,
      form: 'Share allotment',
      filed: `${1900 + Math.floor(i / 4)}-0${(i % 9) + 1}-11`,
      financial_year: null,
      shares: 100 + i,
      raised_inr: 100000 + i,
    })),
  };

  it('caps the timeline and says how many are held back', async () => {
    const user = userEvent.setup();
    const result = runPipeline(many);
    render(<Timeline entries={result.timeline} issues={result.issues} />);

    expect(document.querySelectorAll('.tl__item')).toHaveLength(120);
    expect(screen.getByText(/Showing the first 120 of 400 filings/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Show all 400/ }));
    expect(document.querySelectorAll('.tl__item')).toHaveLength(400);
    expect(screen.getByText(/Showing all 400 filings/)).toBeInTheDocument();
  });

  it('caps the year table to the most recent years', async () => {
    const user = userEvent.setup();
    const years = runPipeline({
      company: 'Long History Limited',
      filings: Array.from({ length: 120 }, (_, i) => ({
        id: `Y${i}`,
        form: 'Accounts',
        filed: `${1901 + i}-10-20`,
        financial_year: `${1900 + i}-${String((1901 + i) % 100).padStart(2, '0')}`,
        unit: 'lakhs',
        revenue: 100 + i,
        profit: 10 + i,
      })),
    }).years;
    render(<FinancialTable years={years} />);

    const table = () => screen.getByRole('table');
    expect(within(table()).getAllByText(/^FY \d{4}-\d{2}$/)).toHaveLength(40);
    // The most recent year is kept; the earliest is the one held back.
    expect(within(table()).getByText('FY 2019-20')).toBeInTheDocument();
    expect(within(table()).queryByText('FY 1900-01')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Show all 120/ }));
    expect(within(table()).getByText('FY 1900-01')).toBeInTheDocument();
  });

  it('does not cap a dataset that is already short', () => {
    render(<App />);
    expect(screen.queryByText(/Showing the first/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Showing the most recent/)).not.toBeInTheDocument();
  });
});

describe('the whole dashboard', () => {
  it('renders the supplied dataset without crashing', () => {
    render(<App />);
    expect(
      screen.getByRole('heading', { name: 'Tarangini Packaging Private Limited' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /The story in a minute/i })).toBeInTheDocument();
  });

  it('shows the suspect year as filed by default', () => {
    render(<App />);
    // The same wording appears in the banner and in the findings panel.
    expect(screen.getAllByText(/may be recorded in the wrong unit/i).length).toBeGreaterThan(0);
    const toggle = screen.getByRole('checkbox', { name: /read FY 2023-24 as crores/i });
    expect(toggle).not.toBeChecked();
  });

  it('applies the alternative reading only when switched on', async () => {
    const user = userEvent.setup();
    render(<App />);

    const table = screen.getByRole('table');
    expect(within(table).getByText('₹8.91 L')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: /read FY 2023-24 as crores/i }));

    const after = screen.getByRole('table');
    expect(within(after).getByText('₹891.00 L')).toBeInTheDocument();
    // The filed figure is still on screen, in its original column.
    expect(within(after).getByText('8.91 lakhs')).toBeInTheDocument();
  });

  it('can switch the alternative reading back off again', async () => {
    const user = userEvent.setup();
    render(<App />);
    const toggle = () => screen.getByRole('checkbox', { name: /read FY 2023-24 as crores/i });

    await user.click(toggle());
    expect(toggle()).toBeChecked();
    expect(within(screen.getByRole('table')).getByText('₹891.00 L')).toBeInTheDocument();

    await user.click(toggle());
    expect(toggle()).not.toBeChecked();
    expect(within(screen.getByRole('table')).getByText('₹8.91 L')).toBeInTheDocument();
  });

  it('heading says which figure is on screen, and changes with the toggle', async () => {
    // The heading was hardcoded to "shown as filed" and kept saying so while
    // the charts displayed the hypothetical reading.
    const user = userEvent.setup();
    render(<App />);
    const toggle = () => screen.getByRole('checkbox', { name: /read FY 2023-24 as crores/i });
    const heading = () =>
      screen.getByText(/FY 2023-24 may be recorded in the wrong unit/i, { selector: '.override__title' });

    expect(heading()).toHaveTextContent(/showing the figure as filed/i);
    expect(heading()).not.toHaveTextContent(/hypothetical/i);

    await user.click(toggle());
    expect(heading()).toHaveTextContent(/showing the hypothetical reading in crores/i);
    expect(heading()).not.toHaveTextContent(/as filed/i);

    await user.click(toggle());
    expect(heading()).toHaveTextContent(/showing the figure as filed/i);
    expect(heading()).not.toHaveTextContent(/hypothetical/i);
  });

  it('banner body describes the live state, not a fixed one', async () => {
    const user = userEvent.setup();
    render(<App />);
    const banner = () => document.querySelector('.override__text') as HTMLElement;

    expect(banner()).toHaveTextContent(/Nothing has been changed/i);

    await user.click(screen.getByRole('checkbox', { name: /read FY 2023-24 as crores/i }));
    expect(banner()).toHaveTextContent(/currently using ₹891\.00 L/i);
    expect(banner()).toHaveTextContent(/the filing still says 8\.91 lakhs/i);
    expect(banner()).toHaveTextContent(/Switch it off to go back to the filed figure/i);
    expect(banner()).not.toHaveTextContent(/Nothing has been changed/i);
  });

  it('rejects an invalid paste without losing the loaded dataset', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /change dataset/i }));
    await user.click(screen.getByRole('tab', { name: /paste json/i }));
    await user.type(screen.getByLabelText(/filings json/i), '{{ broken');
    await user.click(screen.getByRole('button', { name: /load this json/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/not valid JSON/i);
    expect(
      screen.getByRole('heading', { name: 'Tarangini Packaging Private Limited' }),
    ).toBeInTheDocument();
  });

  it('loads a pasted dataset and replaces the view', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /change dataset/i }));
    await user.click(screen.getByRole('tab', { name: /paste json/i }));

    const replacement = JSON.stringify({
      company: 'Another Company Private Limited',
      filings: [accounts('N1', '2022-10-01', '2021-22', 120, 12)],
    });
    await user.click(screen.getByLabelText(/filings json/i));
    await user.paste(replacement);
    await user.click(screen.getByRole('button', { name: /load this json/i }));

    expect(
      screen.getByRole('heading', { name: 'Another Company Private Limited' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Tarangini Packaging Private Limited')).not.toBeInTheDocument();
  });

  it('shows an empty state for a dataset with no filings', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /change dataset/i }));
    await user.click(screen.getByRole('tab', { name: /paste json/i }));
    await user.click(screen.getByLabelText(/filings json/i));
    await user.paste(JSON.stringify({ company: 'Empty Ltd', filings: [] }));
    await user.click(screen.getByRole('button', { name: /load this json/i }));

    expect(screen.getByText(/Nothing to show yet/i)).toBeInTheDocument();
  });

  it('returns to the bundled sample on reset', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /change dataset/i }));
    await user.click(screen.getByRole('tab', { name: /paste json/i }));
    await user.click(screen.getByLabelText(/filings json/i));
    await user.paste(JSON.stringify({ company: 'Temp Ltd', filings: [] }));
    await user.click(screen.getByRole('button', { name: /load this json/i }));
    expect(screen.getByText(/Nothing to show yet/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /change dataset/i }));
    await user.click(screen.getByRole('button', { name: /reset to the bundled sample/i }));
    expect(
      screen.getByRole('heading', { name: 'Tarangini Packaging Private Limited' }),
    ).toBeInTheDocument();
  });

  it('states both the source record count and the unique filing count', () => {
    render(<App />);
    expect(screen.getByText(/18 unique filings/)).toBeInTheDocument();
    expect(screen.getByText(/19 records in the file/)).toBeInTheDocument();
    expect(screen.getByText(/1 exact duplicate collapsed/)).toBeInTheDocument();
  });

  it('shows the dataset\'s own disclaimer where it cannot be missed', () => {
    render(<App />);
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('This company and every figure are made up.');
  });

  it('labels directors as recorded rather than current', () => {
    render(<App />);
    expect(screen.getByText('Latest recorded directors')).toBeInTheDocument();
    expect(screen.queryByText('Directors now')).not.toBeInTheDocument();
    expect(screen.getByText(/as at the last change filed, 2 Dec 2020/)).toBeInTheDocument();
  });

  it('lists processing steps apart from data problems', () => {
    render(<App />);
    expect(screen.getByText(/^Processing applied · \d+$/)).toBeInTheDocument();
    expect(screen.getByText(/Figures were filed in 3 different units/)).toBeInTheDocument();
    expect(screen.getByText('Records were put into filing-date order')).toBeInTheDocument();
  });

  it('does not count processing steps as findings', () => {
    render(<App />);
    // Seven data problems; the two processing steps are reported separately.
    expect(screen.getByText('7 findings')).toBeInTheDocument();
    expect(screen.getByText(/2 processing steps were applied/)).toBeInTheDocument();
  });

  it('keeps the filing date and the reporting period visibly separate', () => {
    render(<App />);
    expect(screen.getAllByText(/Reports on FY 2018-19/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/29 Oct 2019/).length).toBeGreaterThan(0);
  });
});
