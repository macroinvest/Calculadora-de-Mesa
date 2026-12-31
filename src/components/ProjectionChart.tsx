import { memo, useMemo, useState } from 'react';
import type { ProjectionPoint } from '../types';
import { formatBRL } from '../lib/format';

interface ProjectionChartProps {
  points: ProjectionPoint[];
  target: number;
  drawdown: number;
}

const CHART_WIDTH = 760;
const CHART_HEIGHT = 270;
const PAD_L = 92;
const PAD_R = 24;
const PAD_T = 22;
const PAD_B = 34;
const PLOT_W = CHART_WIDTH - PAD_L - PAD_R;
const PLOT_H = CHART_HEIGHT - PAD_T - PAD_B;

export const ProjectionChart = memo(function ProjectionChart({
  points,
  target,
  drawdown,
}: ProjectionChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chart = useMemo(() => {
    if (points.length < 2) return null;

    let rawMin = Math.min(0, target);
    let rawMax = Math.max(0, target * 1.15);
    for (const p of points) {
      if (p.base < rawMin) rawMin = p.base;
      if (p.optimistic < rawMin) rawMin = p.optimistic;
      if (p.conservative < rawMin) rawMin = p.conservative;
      if (p.base > rawMax) rawMax = p.base;
      if (p.optimistic > rawMax) rawMax = p.optimistic;
      if (p.conservative > rawMax) rawMax = p.conservative;
    }

    const showFloor = rawMin < -drawdown * 0.35;
    const approxSpan =
      (showFloor
        ? Math.max(rawMax, target) - Math.min(rawMin, -drawdown)
        : rawMax - Math.min(rawMin, 0)) || 1000;
    const rawStep = approxSpan / 4;
    const magnitude = Math.pow(10, Math.floor(Math.log10(Math.max(1, rawStep))));
    const niceNorm = rawStep / magnitude;
    const niceStep =
      niceNorm <= 1
        ? magnitude
        : niceNorm <= 2
          ? 2 * magnitude
          : niceNorm <= 5
            ? 5 * magnitude
            : 10 * magnitude;

    const yMin =
      Math.floor((showFloor ? Math.min(rawMin, -drawdown) : Math.min(rawMin, 0)) / niceStep) *
      niceStep;
    const yMax = Math.ceil((rawMax * 1.05) / niceStep) * niceStep;
    const ySpan = Math.max(niceStep, yMax - yMin);

    const maxDay = points[points.length - 1].day;
    const xPos = (day: number) => PAD_L + (day / Math.max(1, maxDay)) * PLOT_W;
    const yPos = (val: number) => PAD_T + ((yMax - val) / ySpan) * PLOT_H;

    const buildPath = (key: 'base' | 'optimistic' | 'conservative') =>
      points
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xPos(p.day).toFixed(1)} ${yPos(p[key]).toFixed(1)}`)
        .join(' ');

    const yTicks: Array<{ value: number; y: number }> = [];
    for (let v = yMin; v <= yMax + niceStep * 0.1; v += niceStep) {
      const rounded = Math.round(v);
      yTicks.push({ value: rounded, y: yPos(rounded) });
    }

    const xTickStride = Math.max(1, Math.round(maxDay / 5));
    const xTicks = points
      .filter((p, idx) => idx === 0 || idx === points.length - 1 || p.day % xTickStride === 0)
      .map((p) => ({ day: p.day, x: xPos(p.day) }));

    const colW = PLOT_W / Math.max(1, points.length - 1);
    const plottedPoints = points.map((p) => ({
      day: p.day,
      x: xPos(p.day),
      yBase: yPos(p.base),
      yOpt: yPos(p.optimistic),
      yCons: yPos(p.conservative),
    }));

    return {
      showFloor,
      showZero: yMin <= 0 && yMax >= 0,
      yZero: yPos(0),
      yTarget: yPos(target),
      yFloor: yPos(-drawdown),
      yTicks,
      xTicks,
      colW,
      plottedPoints,
      pathBase: buildPath('base'),
      pathOpt: buildPath('optimistic'),
      pathCons: buildPath('conservative'),
    };
  }, [points, target, drawdown]);

  if (!chart) {
    return (
      <div className="h-64 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Defina pelo menos 1 dia útil válido para visualizar a projeção.
      </div>
    );
  }

  const safeHoverIdx = hoverIdx !== null && hoverIdx < points.length ? hoverIdx : null;
  const activePoint = safeHoverIdx !== null ? points[safeHoverIdx] : points[points.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 bg-teal-700 dark:bg-teal-400" />
            Base
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 bg-emerald-600 dark:bg-emerald-400 border-t border-dashed border-emerald-600" />
            Otimista (+8% acerto)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 bg-amber-600 dark:bg-amber-400" />
            Conservador (−12% acerto)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 border-t border-dashed border-slate-500" />
            Meta ({formatBRL(target, false)})
          </span>
        </div>
        {activePoint && (
          <div className="text-[11px] sm:text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200 leading-snug">
            Dia {activePoint.day}: Base {formatBRL(activePoint.base, false)} · Otim {formatBRL(activePoint.optimistic, false)} · Cons {formatBRL(activePoint.conservative, false)}
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto table-scroll">
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="w-full h-auto select-none"
          role="img"
          aria-label="Curva de projeção financeira para os cenários Base, Otimista e Conservador"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Horizontal grid lines */}
          {chart.yTicks.map((tick) => (
            <g key={tick.value}>
              <line
                x1={PAD_L}
                y1={tick.y}
                x2={CHART_WIDTH - PAD_R}
                y2={tick.y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth={1}
              />
              <text
                x={PAD_L - 8}
                y={tick.y + 4}
                textAnchor="end"
                className="fill-slate-500 dark:fill-slate-400 text-[15px] sm:text-[10px] font-mono tabular-nums"
              >
                {formatBRL(tick.value, false)}
              </text>
            </g>
          ))}

          {/* Zero line */}
          {chart.showZero && (
            <line
              x1={PAD_L}
              y1={chart.yZero}
              x2={CHART_WIDTH - PAD_R}
              y2={chart.yZero}
              className="stroke-slate-400 dark:stroke-slate-600"
              strokeWidth={1}
            />
          )}

          {/* Target dashed line */}
          <line
            x1={PAD_L}
            y1={chart.yTarget}
            x2={CHART_WIDTH - PAD_R}
            y2={chart.yTarget}
            className="stroke-slate-500 dark:stroke-slate-400"
            strokeWidth={1.25}
            strokeDasharray="5 4"
          />

          {/* Optional drawdown floor */}
          {chart.showFloor && (
            <line
              x1={PAD_L}
              y1={chart.yFloor}
              x2={CHART_WIDTH - PAD_R}
              y2={chart.yFloor}
              className="stroke-red-600 dark:stroke-red-400"
              strokeWidth={1.25}
              strokeDasharray="4 4"
            />
          )}

          {/* Curves */}
          <path
            d={chart.pathCons}
            fill="none"
            className="stroke-amber-600 dark:stroke-amber-400"
            strokeWidth={1.75}
            strokeDasharray="4 3"
          />
          <path
            d={chart.pathOpt}
            fill="none"
            className="stroke-emerald-600 dark:stroke-emerald-400"
            strokeWidth={1.75}
            strokeDasharray="6 3"
          />
          <path
            d={chart.pathBase}
            fill="none"
            className="stroke-teal-700 dark:stroke-teal-400"
            strokeWidth={2.5}
          />

          {/* X-axis labels */}
          {chart.xTicks.map((tick) => (
            <text
              key={tick.day}
              x={tick.x}
              y={CHART_HEIGHT - 10}
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 text-[15px] sm:text-[10px] font-mono tabular-nums"
            >
              D{tick.day}
            </text>
          ))}

          {/* Interactive hover columns */}
          {chart.plottedPoints.map((pt, idx) => (
            <g key={pt.day}>
              <rect
                x={pt.x - chart.colW / 2}
                y={PAD_T}
                width={chart.colW}
                height={PLOT_H}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
                onFocus={() => setHoverIdx(idx)}
              />
              {safeHoverIdx === idx && (
                <>
                  <line
                    x1={pt.x}
                    y1={PAD_T}
                    x2={pt.x}
                    y2={PAD_T + PLOT_H}
                    className="stroke-slate-400 dark:stroke-slate-600"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                  <circle cx={pt.x} cy={pt.yBase} r={4} className="fill-teal-700 dark:fill-teal-400" />
                  <circle cx={pt.x} cy={pt.yOpt} r={3.5} className="fill-emerald-600 dark:fill-emerald-400" />
                  <circle cx={pt.x} cy={pt.yCons} r={3.5} className="fill-amber-600 dark:fill-amber-400" />
                </>
              )}
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
});
