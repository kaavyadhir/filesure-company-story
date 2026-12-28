import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Customized,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { FinancialYearRow } from '../domain/types';
import {
  chooseAxisScale,
  estimateAxisWidth,
  formatAxisTick,
  formatLakhWithCrore,
  formatOriginal,
  formatSignedLakh,
} from '../domain/units';
import { Card } from './Primitives';

/**
 * Revenue and profit by financial year.
 *
 * A year with no filing is a null in the series, not a zero, and
 * `connectNulls` is left off so the line breaks across it. The gap is also
 * shaded and labelled, because a break alone can read as a rendering fault.
 */

type ChartRow = {
  fy: string;
  revenue: number | null;
  profit: number | null;
  status: FinancialYearRow['status'];
  unitSuspect: boolean;
  overridden: boolean;
  originalRevenue: string;
  originalProfit: string;
};

const AXIS = { stroke: '#a5a0b2', fontSize: 11 };
const GRID = '#e7e4ef';
const ACCENT = '#5a41c8';
const POS = '#11705c';
const NEG = '#b3324f';

function shortFy(fy: string): string {
  return fy.length === 7 ? `${fy.slice(2)}` : fy;
}

export function FinancialCharts({ years }: { years: ReadonlyArray<FinancialYearRow> }) {
  const data: ChartRow[] = useMemo(
    () =>
      years.map((y) => ({
        fy: y.financialYear,
        revenue: y.effective?.revenue.lakh ?? null,
        profit: y.effective?.profit.lakh ?? null,
        status: y.status,
        unitSuspect: y.unitSuspect,
        overridden: y.effective?.revenue.overridden ?? false,
        originalRevenue: y.effective ? formatOriginal(y.effective.revenue) : '—',
        originalProfit: y.effective ? formatOriginal(y.effective.profit) : '—',
      })),
    [years],
  );

  // Exactly the years that carry no usable figure — no neighbours included.
  const gapYears = useMemo(() => findGapYears(data), [data]);

  // Each chart picks its own unit from its own values, so the profit axis is
  // not forced onto the revenue axis's scale.
  const revenueAxis = useMemo(() => {
    const values = data.map((d) => d.revenue);
    const scale = chooseAxisScale(values);
    return { scale, width: estimateAxisWidth(values, scale) };
  }, [data]);
  const profitAxis = useMemo(() => {
    const values = data.map((d) => d.profit);
    const scale = chooseAxisScale(values);
    return { scale, width: estimateAxisWidth(values, scale) };
  }, [data]);
  const hasAnyFigure = data.some((d) => d.revenue !== null || d.profit !== null);

  if (!hasAnyFigure) {
    return (
      <Card title="Revenue and profit" hint="By financial year, normalised to lakhs.">
        <p className="muted" style={{ fontSize: 13.5 }}>
          No figures in this dataset could be placed on a comparable scale, so there is nothing to
          chart. The year-wise table below still lists everything that was filed.
        </p>
      </Card>
    );
  }

  return (
    <div className="charts">
      <Card
        title="Revenue by financial year"
        hint={`₹ ${revenueAxis.scale.caption}. The line breaks where the dataset has no filing.`}
      >
        <div className="chart__frame">
          <ResponsiveContainer width="100%" height={252}>
            <LineChart data={data} margin={{ top: 8, right: 10, bottom: 4, left: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <Customized
                component={(props: Record<string, unknown>) => (
                  <GapColumns {...props} gapYears={gapYears} />
                )}
              />
              <XAxis
                dataKey="fy"
                tickFormatter={shortFy}
                tickLine={false}
                axisLine={{ stroke: GRID }}
                tick={AXIS}
              />
              <YAxis
                tickFormatter={(v: number) => formatAxisTick(v, revenueAxis.scale)}
                tickLine={false}
                axisLine={false}
                tick={AXIS}
                width={revenueAxis.width}
              />
              <Tooltip content={<FinancialTooltip metric="revenue" />} cursor={{ stroke: GRID }} />
              <Line
                type="linear"
                dataKey="revenue"
                stroke={ACCENT}
                strokeWidth={2.25}
                connectNulls={false}
                dot={renderRevenueDot}
                activeDot={{ r: 5, fill: ACCENT, stroke: '#fff', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <Legend
          items={[
            { color: ACCENT, label: 'Revenue as shown' },
            { gap: true, label: 'No filing in this dataset' },
            { color: '#8f5516', label: 'Suspected unit problem', ring: true },
          ]}
        />
      </Card>

      <Card
        title="Profit by financial year"
        hint={`₹ ${profitAxis.scale.caption}. The dataset does not say whether this is before or after tax.`}
      >
        <div className="chart__frame">
          <ResponsiveContainer width="100%" height={252}>
            <BarChart data={data} margin={{ top: 8, right: 10, bottom: 4, left: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <Customized
                component={(props: Record<string, unknown>) => (
                  <GapColumns {...props} gapYears={gapYears} />
                )}
              />
              <XAxis
                dataKey="fy"
                tickFormatter={shortFy}
                tickLine={false}
                axisLine={{ stroke: GRID }}
                tick={AXIS}
              />
              <YAxis
                tickFormatter={(v: number) => formatAxisTick(v, profitAxis.scale)}
                tickLine={false}
                axisLine={false}
                tick={AXIS}
                width={profitAxis.width}
              />
              <ReferenceLine y={0} stroke="#c9c3d8" />
              <Tooltip
                content={<FinancialTooltip metric="profit" />}
                cursor={{ fill: 'rgba(90,65,200,0.055)' }}
              />
              <Bar dataKey="profit" radius={[3, 3, 0, 0]} isAnimationActive={false} maxBarSize={44}>
                {data.map((row) => (
                  <Cell
                    key={row.fy}
                    fill={row.profit === null ? 'transparent' : row.profit < 0 ? NEG : POS}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Legend
          items={[
            { color: POS, label: 'Profit' },
            { color: NEG, label: 'Loss' },
            { gap: true, label: 'No filing in this dataset' },
          ]}
        />
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */

/** The financial years that carry no usable figure at all. */
export function findGapYears(data: ReadonlyArray<ChartRow>): string[] {
  return data.filter((d) => d.revenue === null && d.profit === null).map((d) => d.fy);
}

/**
 * Shades exactly the category slot of each missing year.
 *
 * `ReferenceArea` on a category axis anchors to category centres, so a band
 * drawn from the previous year to the next covers two whole intervals and
 * reads as though three years were missing. Drawing against the axis scale
 * gives one slot, bounded by the midpoints either side of the missing year,
 * so neighbouring years stay visibly unshaded.
 */
function GapColumns(props: Record<string, unknown>): React.ReactElement | null {
  const gapYears = (props.gapYears as string[] | undefined) ?? [];
  if (gapYears.length === 0) return null;

  const axisMap = props.xAxisMap as Record<string, { scale?: unknown }> | undefined;
  const offset = props.offset as
    | { top?: number; left?: number; width?: number; height?: number }
    | undefined;
  const axis = axisMap ? Object.values(axisMap)[0] : undefined;
  const scale = axis?.scale as
    | (((v: string) => number | undefined) & { bandwidth?: () => number; step?: () => number })
    | undefined;

  if (typeof scale !== 'function' || !offset) return null;

  const bandwidth = typeof scale.bandwidth === 'function' ? scale.bandwidth() : 0;
  const step = typeof scale.step === 'function' ? scale.step() : bandwidth;
  if (!step) return null;

  const top = offset.top ?? 0;
  const height = offset.height ?? 0;
  const minX = offset.left ?? 0;
  const maxX = minX + (offset.width ?? 0);

  return (
    <g aria-hidden>
      {gapYears.map((fy) => {
        const pos = scale(fy);
        if (typeof pos !== 'number' || Number.isNaN(pos)) return null;
        const centre = pos + bandwidth / 2;
        const left = Math.max(minX, centre - step / 2);
        const right = Math.min(maxX, centre + step / 2);
        if (right <= left) return null;
        return (
          <rect
            key={`gap-${fy}`}
            x={left}
            y={top}
            width={right - left}
            height={height}
            fill="#efecf6"
          />
        );
      })}
    </g>
  );
}

/** Marks suspect and reinterpreted points so they are not read as ordinary. */
function renderRevenueDot(props: unknown): React.ReactElement {
  const p = props as { cx?: number; cy?: number; payload?: ChartRow };
  const { cx, cy, payload } = p;
  if (cx == null || cy == null || !payload || payload.revenue === null) {
    return <g key={`empty-${payload?.fy ?? Math.random()}`} />;
  }
  if (payload.unitSuspect || payload.overridden) {
    return (
      <g key={payload.fy}>
        <circle cx={cx} cy={cy} r={6.5} fill="none" stroke="#8f5516" strokeWidth={1.5} />
        <circle cx={cx} cy={cy} r={3.2} fill="#8f5516" />
      </g>
    );
  }
  return (
    <circle
      key={payload.fy}
      cx={cx}
      cy={cy}
      r={3.4}
      fill={ACCENT}
      stroke="#fff"
      strokeWidth={1.5}
    />
  );
}

type TooltipProps = {
  active?: boolean;
  payload?: Array<{ payload: ChartRow }>;
  metric: 'revenue' | 'profit';
};

function FinancialTooltip({ active, payload, metric }: TooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]!.payload;

  const value = metric === 'revenue' ? row.revenue : row.profit;
  const original = metric === 'revenue' ? row.originalRevenue : row.originalProfit;

  return (
    <div className="tooltip">
      <div className="tooltip__fy">FY {row.fy}</div>

      {row.status === 'no-filing' ? (
        <div className="tooltip__row">
          <span>No filing in this dataset</span>
        </div>
      ) : row.status === 'conflicted' ? (
        <div className="tooltip__row">
          <span>Conflicting filings — no figure shown</span>
        </div>
      ) : (
        <>
          <div className="tooltip__row">
            <span className="muted">{metric === 'revenue' ? 'Revenue' : 'Profit'}</span>
            <strong className="num">
              {metric === 'revenue' ? formatLakhWithCrore(value) : formatSignedLakh(value)}
            </strong>
          </div>
          <div className="tooltip__row">
            <span className="muted">As filed</span>
            <span className="num">{original}</span>
          </div>
        </>
      )}

      {row.status === 'revised' && (
        <div className="tooltip__note">From a filing marked as a revision.</div>
      )}
      {row.overridden && (
        <div className="tooltip__note">
          Hypothetical reading. The filed figure is unchanged in the source.
        </div>
      )}
      {row.unitSuspect && !row.overridden && (
        <div className="tooltip__note">
          Shown exactly as filed. The scale of this figure looks wrong against its neighbours.
        </div>
      )}
    </div>
  );
}

function Legend({
  items,
}: {
  items: Array<{ color?: string; gap?: boolean; ring?: boolean; label: string }>;
}) {
  return (
    <div className="chart__legend">
      {items.map((item) => (
        <span className="chart__legend-item" key={item.label}>
          {item.gap ? (
            <span className="chart__swatch chart__swatch--gap" />
          ) : (
            <span
              className="chart__swatch"
              style={
                item.ring
                  ? { background: 'transparent', border: `2px solid ${item.color}`, borderRadius: 999 }
                  : { background: item.color }
              }
            />
          )}
          {item.label}
        </span>
      ))}
    </div>
  );
}
