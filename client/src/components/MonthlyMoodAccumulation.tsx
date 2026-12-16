import { Fragment, useMemo } from "react";
import { MOODS, type TMoodKey } from "../constants/moods";
import type { TAggregatedRow } from "../utils/types";

const formatValue = (value: number) => {
  if (Number.isInteger(value)) return value.toString();
  return value.toFixed(1).replace(/\.0$/, "");
};

// Tint strength for a count, as a percentage of the mood colour laid over the
// panel. Capped so the normal text colour stays readable on every mood in both
// themes; the number in the cell carries the exact value.
const MIN_TINT = 10;
const MAX_TINT = 46;
const tintFor = (value: number, max: number) =>
  value <= 0 || max <= 0 ? 0 : Math.round(MIN_TINT + (MAX_TINT - MIN_TINT) * Math.min(value / max, 1));

type TProps = {
  data: TAggregatedRow[];
};

export const MonthlyMoodAccumulation = ({ data }: TProps) => {
  const maxValue = useMemo(() => Math.max(0, ...data.flatMap((row) => MOODS.map((mood) => row[mood.key]))), [data]);
  const totals = useMemo(() => {
    const sums = {} as Record<TMoodKey, number>;
    MOODS.forEach((mood) => {
      sums[mood.key] = data.reduce((sum, row) => sum + row[mood.key], 0);
    });
    return sums;
  }, [data]);

  return (
    <div className="grid-wrapper">
      <div className="grid" style={{ gridTemplateColumns: `84px repeat(${MOODS.length}, minmax(68px, 1fr))` }}>
        <div className="grid__spacer" />
        {MOODS.map((mood) => (
          <div key={mood.key} className="grid__header">
            {mood.key}
          </div>
        ))}
        {data.map((row) => (
          <Fragment key={row.month}>
            <div className="grid__month">{row.month}</div>
            {MOODS.map((mood) => {
              const value = row[mood.key];
              const tint = tintFor(value, maxValue);

              return (
                <div
                  key={`${row.month}-${mood.key}`}
                  className="grid__cell"
                  style={{ background: `color-mix(in srgb, ${mood.color} ${tint}%, transparent)` }}
                  title={`${row.month} – ${mood.key}: ${value} day${value === 1 ? "" : "s"}`}
                >
                  <span className={`grid__value${value === 0 ? " grid__value--zero" : ""}`}>{formatValue(value)}</span>
                </div>
              );
            })}
          </Fragment>
        ))}
        <div className="grid__month grid__month--total">Total</div>
        {MOODS.map((mood) => {
          const value = totals[mood.key] ?? 0;
          return (
            <div
              key={`total-${mood.key}`}
              className="grid__cell grid__cell--total"
              style={{ background: mood.color }}
              title={`Total – ${mood.key}: ${value} day${value === 1 ? "" : "s"}`}
            >
              <span className="grid__value" style={{ color: mood.ink }}>
                {formatValue(value)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
