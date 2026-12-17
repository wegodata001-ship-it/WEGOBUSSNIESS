"use client";

import { useState, type ReactNode } from "react";

/**
 * Small charts without a library (the project has none): horizontal bars, a trend line and
 * a funnel. Colours come from CSS variables (--chart-1 / --chart-2, validated for light and
 * dark), text stays in the normal text colours, and every mark has a hover tooltip.
 */

export type BarRow = { key: string; label: string; value: number; hint?: string };

/** One series, horizontal bars: reads well in RTL and on a 390px phone. */
export function HBarChart({
  rows,
  format = (value) => String(value),
  empty = "—",
  max: fixedMax,
  testId,
  onSelect,
}: {
  rows: BarRow[];
  format?: (value: number) => string;
  empty?: ReactNode;
  max?: number;
  testId?: string;
  onSelect?: (key: string) => void;
}) {
  if (!rows.length) return <p className="py-4 text-center text-sm text-slate-400">{empty}</p>;
  const max = Math.max(1, fixedMax ?? Math.max(...rows.map((row) => row.value)));
  return (
    <ul className="space-y-2.5" data-testid={testId}>
      {rows.map((row) => {
        const width = row.value > 0 ? Math.max(2, (row.value / max) * 100) : 0;
        const content = (
          <>
            <span className="mb-1 flex items-baseline justify-between gap-2 text-xs">
              <span className="min-w-0 truncate text-slate-700">{row.label}</span>
              <span className="shrink-0 tabular-nums text-slate-900">
                <b>{format(row.value)}</b>
                {row.hint ? <span className="ms-1 text-slate-500">{row.hint}</span> : null}
              </span>
            </span>
            <span className="block h-2.5 rounded-e-[4px] bg-slate-100">
              <span className="block h-2.5 rounded-e-[4px] bg-[var(--chart-1)] transition-[width]" style={{ width: `${width}%` }} />
            </span>
          </>
        );
        return (
          <li key={row.key || "none"} title={`${row.label}: ${format(row.value)}${row.hint ? ` ${row.hint}` : ""}`} data-testid="bar-row" data-key={row.key}>
            {onSelect ? (
              <button type="button" onClick={() => onSelect(row.key)} className="block w-full rounded-lg text-start hover:bg-slate-50">
                {content}
              </button>
            ) : (
              <span className="block">{content}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export type TrendSeries = { name: string; values: number[]; color: string };

/** Up to two series over time on one axis (counts). Hover a column for its numbers. */
export function TrendChart({
  labels,
  series,
  testId,
  height = 180,
}: {
  labels: string[];
  series: TrendSeries[];
  testId?: string;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 640;
  const pad = { top: 12, bottom: 26, start: 30, end: 12 };
  const max = Math.max(1, ...series.flatMap((item) => item.values));
  const niceMax = max <= 4 ? max : Math.ceil(max / 4) * 4;
  const plotWidth = width - pad.start - pad.end;
  const plotHeight = height - pad.top - pad.bottom;
  const step = labels.length > 1 ? plotWidth / (labels.length - 1) : 0;
  const x = (index: number) => (labels.length > 1 ? pad.start + index * step : pad.start + plotWidth / 2);
  const y = (value: number) => pad.top + plotHeight - (value / niceMax) * plotHeight;
  const ticks = [0, niceMax / 2, niceMax].map((value) => Math.round(value * 10) / 10);
  const labelEvery = Math.max(1, Math.ceil(labels.length / 8));

  if (!labels.length) return <p className="py-4 text-center text-sm text-slate-400">—</p>;
  return (
    <div className="space-y-2" data-testid={testId}>
      {series.length > 1 ? (
        <ul className="flex flex-wrap gap-3 text-xs text-slate-600">
          {series.map((item) => (
            <li key={item.name} className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded-full" style={{ background: item.color }} />
              {item.name}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="relative" dir="ltr">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={series.map((item) => item.name).join(" / ")}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={pad.start} x2={width - pad.end} y1={y(tick)} y2={y(tick)} stroke="var(--chart-grid)" strokeWidth={1} />
              <text x={pad.start - 6} y={y(tick) + 4} textAnchor="end" className="fill-slate-500" fontSize={11}>{tick}</text>
            </g>
          ))}
          {labels.map((label, index) => (index % labelEvery === 0 || index === labels.length - 1 ? (
            <text key={label} x={x(index)} y={height - 8} textAnchor="middle" className="fill-slate-500" fontSize={11}>{label}</text>
          ) : null))}
          {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + plotHeight} stroke="var(--chart-grid)" strokeWidth={1.5} /> : null}
          {series.map((item) => (
            <g key={item.name}>
              <polyline
                fill="none"
                stroke={item.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={item.values.map((value, index) => `${x(index)},${y(value)}`).join(" ")}
              />
              {item.values.map((value, index) => (
                <circle key={index} cx={x(index)} cy={y(value)} r={hover === index ? 4.5 : 3} fill={item.color} stroke="var(--surface)" strokeWidth={2} />
              ))}
            </g>
          ))}
          {labels.map((label, index) => (
            <rect
              key={`hit-${label}`}
              x={x(index) - Math.max(step, 24) / 2}
              y={pad.top}
              width={Math.max(step, 24)}
              height={plotHeight}
              fill="transparent"
              onMouseEnter={() => setHover(index)}
              onMouseLeave={() => setHover(null)}
              onClick={() => setHover(index)}
            >
              <title>{`${label}: ${series.map((item) => `${item.name} ${item.values[index] ?? 0}`).join(" · ")}`}</title>
            </rect>
          ))}
        </svg>
        {hover !== null ? (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-[var(--line)] bg-white px-2 py-1 text-xs shadow-[var(--shadow)]"
            style={{ left: `${(x(hover) / width) * 100}%` }}
            data-testid="trend-tooltip"
          >
            <p className="font-semibold text-slate-900">{labels[hover]}</p>
            {series.map((item) => (
              <p key={item.name} className="flex items-center gap-1 text-slate-700">
                <span className="h-2 w-2 rounded-full" style={{ background: item.color }} />
                {item.name}: <b className="tabular-nums">{item.values[hover] ?? 0}</b>
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export type FunnelStep = { key: string; label: string; count: number; percent: number };

/**
 * Funnel: one centred bar per stage (width = share of the first stage) and the pass-through
 * percent between consecutive stages.
 */
export function FunnelChart({ steps, passLabel, testId }: { steps: FunnelStep[]; passLabel: (percent: number) => string; testId?: string }) {
  const first = Math.max(1, steps[0]?.count ?? 1);
  return (
    <ol className="space-y-1" data-testid={testId}>
      {steps.map((step, index) => {
        const previous = index > 0 ? steps[index - 1]! : null;
        const pass = previous ? (previous.count ? Math.round((step.count / previous.count) * 1000) / 10 : 0) : null;
        return (
          <li key={step.key} data-stage={step.key}>
            {pass !== null ? (
              <p className="py-0.5 text-center text-[11px] text-slate-500" data-testid="funnel-pass">↓ {passLabel(pass)}</p>
            ) : null}
            <div className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-2 sm:grid-cols-[8rem_1fr_auto]" title={`${step.label}: ${step.count} (${step.percent}%)`}>
              <span className="truncate text-sm text-slate-700">{step.label}</span>
              <span className="flex justify-center">
                <span
                  className="block h-7 rounded-[4px] bg-[var(--chart-1)]"
                  style={{ width: `${step.count ? Math.max(3, (step.count / first) * 100) : 0}%`, opacity: 1 - index * 0.12 }}
                />
              </span>
              <span className="min-w-[4.5rem] text-end text-sm tabular-nums text-slate-900">
                <b data-testid="funnel-count">{step.count}</b> <span className="text-xs text-slate-500">({step.percent}%)</span>
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** KPI tile with the change from the previous period (arrow + percent). */
export function KpiDelta({
  label,
  value,
  change,
  goodWhenUp = true,
  vsLabel,
  testId,
}: {
  label: string;
  value: ReactNode;
  /** Percent change vs. previous period; null = nothing to compare. */
  change: number | null;
  goodWhenUp?: boolean;
  vsLabel: string;
  testId?: string;
}) {
  const up = change !== null && change > 0;
  const down = change !== null && change < 0;
  const good = (up && goodWhenUp) || (down && !goodWhenUp);
  const tone = change === null || change === 0 ? "text-slate-500" : good ? "text-emerald-700" : "text-red-700";
  return (
    <article className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 shadow-[var(--shadow)]" data-testid={testId}>
      <p className="text-xs text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-slate-900" data-testid="kpi-value">{value}</p>
      <p className={`mt-1 flex items-center gap-1 text-xs font-semibold ${tone}`} data-testid="kpi-change" data-change={change ?? ""}>
        {change === null ? "—" : (
          <>
            <span aria-hidden>{up ? "▲" : down ? "▼" : "•"}</span>
            <bdi className="tabular-nums" dir="ltr">{`${change > 0 ? "+" : ""}${change}%`}</bdi>
          </>
        )}
        <span className="font-normal text-slate-500">{vsLabel}</span>
      </p>
    </article>
  );
}
