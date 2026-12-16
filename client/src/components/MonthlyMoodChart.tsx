import { useMemo } from "react";
import { ResponsiveContainer, BarChart, CartesianGrid, XAxis, YAxis, Tooltip, Bar } from "recharts";
import { MOODS, type TMoodKey } from "../constants/moods";
import type { TAggregatedRow } from "../utils/types";

type TStackedBarDatum = {
  month: string;
} & Record<TMoodKey, number>;

const toStackedBarData = (yearData: TAggregatedRow[]): TStackedBarDatum[] =>
  yearData.map((row) => ({
    month: row.month,
    ...MOODS.reduce<Record<TMoodKey, number>>((acc, mood) => {
      acc[mood.key] = row[mood.key];
      return acc;
    }, {} as Record<TMoodKey, number>),
  }));

const formatDays = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

type TTooltipProps = {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<{ payload?: TStackedBarDatum }>;
};

// Rows follow the mood scale (Great first), not the stacking order, and text
// stays in the normal text colours: the swatch carries the mood's identity.
const MoodTooltip = ({ active, label, payload }: TTooltipProps) => {
  const datum = payload?.[0]?.payload;
  if (!active || !datum) return null;
  const total = MOODS.reduce((sum, mood) => sum + datum[mood.key], 0);

  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip__title">
        {label} · {formatDays(total)} day{total === 1 ? "" : "s"}
      </p>
      {MOODS.map((mood) => {
        const value = datum[mood.key];
        return (
          <div key={mood.key} className="chart-tooltip__row">
            <span className="chart-tooltip__swatch" style={{ background: mood.color }} />
            <span>{mood.key}</span>
            <span>{formatDays(value)}</span>
            <span className="chart-tooltip__share">{total === 0 ? "–" : `${Math.round((value / total) * 100)}%`}</span>
          </div>
        );
      })}
    </div>
  );
};

type TProps = {
  data: TAggregatedRow[];
};

export const MonthlyMoodChart = ({ data }: TProps) => {
  const chartData = useMemo(() => toStackedBarData(data), [data]);

  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={chartData}
          stackOffset="expand"
          margin={{ top: 10, right: 8, bottom: 0, left: 0 }}
          barCategoryGap="18%"
        >
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: "var(--chart-axis)" }} />
          <YAxis
            domain={[0, 1]}
            ticks={[0, 0.25, 0.5, 0.75, 1]}
            tickFormatter={(value) => `${Math.round(value * 100)}%`}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          <Tooltip content={<MoodTooltip />} cursor={{ fill: "var(--surface-subtle)" }} />
          {MOODS.map((mood) => (
            <Bar
              key={mood.key}
              dataKey={mood.key}
              stackId="mood"
              fill={mood.color}
              // Hairline between segments; in dark mode it also outlines the black one.
              stroke="var(--chart-gap)"
              strokeWidth={1}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};
