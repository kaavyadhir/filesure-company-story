import type { FinancialYearRow, Issue, Unit, UnitOverrides } from '../domain/types';
import { UNIT_TO_LAKH, formatLakh } from '../domain/units';

/**
 * The opt-in reinterpretation for a suspected unit problem.
 *
 * Default is always the filed figure. The alternative is offered, labelled
 * as hypothetical wherever it appears, and never applied on its own — a
 * dashboard that quietly corrects a filing is worse than one that shows an
 * awkward chart.
 */
export function UnitOverrideBanner({
  issues,
  years,
  overrides,
  onChange,
}: {
  issues: ReadonlyArray<Issue>;
  years: ReadonlyArray<FinancialYearRow>;
  overrides: UnitOverrides;
  onChange: (financialYear: string, unit: Unit | null) => void;
}) {
  const suspects = issues.filter((i) => i.code === 'UNIT_SUSPECT' && i.suggestion);
  if (suspects.length === 0) return null;

  return (
    <>
      {suspects.map((issue) => {
        const { financialYear: fy, unit: suggested } = issue.suggestion!;
        const row = years.find((y) => y.financialYear === fy);
        const filed = row?.effective?.revenue;
        if (!filed || filed.raw === null) return null;

        const on = overrides[fy] !== undefined;
        const asFiled = filed.raw * UNIT_TO_LAKH[filed.rawUnit ?? 'lakhs'];
        const hypothetical = filed.raw * UNIT_TO_LAKH[suggested];

        return (
          <div className="override" key={fy}>
            <div className="override__body">
              {/* The heading states which figure is on screen right now. A
                  fixed "shown as filed" would contradict the charts the
                  moment the alternative reading is switched on, which is
                  exactly the sort of quiet inaccuracy this panel exists to
                  prevent. */}
              <p className="override__title">
                FY {fy} may be recorded in the wrong unit —{' '}
                {on
                  ? `showing the hypothetical reading in ${suggested}`
                  : 'showing the figure as filed'}
              </p>
              <p className="override__text">
                The filing states {filed.raw} {filed.rawUnitLabel}, which is {formatLakh(asFiled)}.
                That breaks sharply against both neighbouring years. Read as {suggested} it would be{' '}
                {formatLakh(hypothetical)}, which fits the surrounding trend.{' '}
                {on
                  ? `The charts and tables are currently using ${formatLakh(
                      hypothetical,
                    )}, marked as hypothetical wherever it appears. This is a hypothesis, not a correction — the filing still says ${
                      filed.raw
                    } ${filed.rawUnitLabel}, and the source file is unchanged. Switch it off to go back to the filed figure.`
                  : 'Nothing has been changed. Switching on the alternative reading marks it as hypothetical everywhere it appears, and never alters the source file.'}
              </p>
            </div>

            <div className="override__actions">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) => onChange(fy, e.target.checked ? suggested : null)}
                />
                <span className="switch__track" aria-hidden />
                <span>
                  Read FY {fy} as {suggested}
                </span>
              </label>
            </div>
          </div>
        );
      })}
    </>
  );
}
