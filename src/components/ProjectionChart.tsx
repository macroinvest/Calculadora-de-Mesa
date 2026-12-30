import { useState } from 'react';
import type { ProjectionPoint } from '../types';
import { formatBRL } from '../lib/format';

interface ProjectionChartProps {
  points: ProjectionPoint[];
  target: number;
  drawdown: number;
}

export function ProjectionChart({ points, target, drawdown }: ProjectionChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length < 2) {
    return (
      <div className="h-64 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Defina pelo menos 1 dia útil válido para visualizar a projeção.
      </div>
    );
  }

  const width = 760;
  const height = 270;
  const padL = 92;
  const padR = 24;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allValues = points.flatMap((p) => [p.base, p.optimistic, p.conservative, target, 0]);
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues, target * 1.15);
  const showFloor = rawMin < -drawdown * 0.35;
  const approxSpan = (showFloor ? Math.max(rawMax, target) - Math.min(rawMin, -drawdown) : rawMax - Math.min(rawMin, 0)) || 1000;
  const rawStep = approxSpan / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(Math.max(1, rawStep))));
  const niceNorm = rawStep / magnitude;
  const niceStep =
    niceNorm <= 1 ? magnitude : niceNorm <= 2 ? 2 * magnitude : niceNorm <= 5 ? 5 * magnitude : 10 * magnitude;

  const yMin = Math.floor((showFloor ? Math.min(rawMin, -drawdown) : Math.min(rawMin, 0)) / niceStep) * niceStep;
  const yMax = Math.ceil((rawMax * 1.05) / niceStep) * niceStep;
  const ySpan = Math.max(niceStep, yMax - yMin);

  const maxDay = points[points.length - 1].day;
  const xPos = (day: number) => padL + (day / Math.max(1, maxDay)) * plotW;
  const yPos = (val: number) => padT + ((yMax - val) / ySpan) * plotH;

  const buildPath = (key: 'base' | 'optimistic' | 'conservative') =>
    points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xPos(p.day).toFixed(1)} ${yPos(p[key]).toFixed(1)}`)
      .join(' ');

  const yTicks: number[] = [];
  for (let v = yMin; v <= yMax + niceStep * 0.1; v += niceStep) {
    yTicks.push(Math.round(v));
  }

  const activePoint = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];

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
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto select-none"
          role="img"
          aria-label="Curva de projeção financeira para os cenários Base, Otimista e Conservador"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Horizontal grid lines */}
          {yTicks.map((tick, i) => {
            const y = yPos(tick);
            return (
              <g key={i}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[15px] sm:text-[10px] font-mono tabular-nums"
                >
                  {formatBRL(tick, false)}
                </text>
              </g>
            );
          })}

          {/* Zero line */}
          {yMin <= 0 && yMax >= 0 && (
            <line
              x1={padL}
              y1={yPos(0)}
              x2={width - padR}
              y2={yPos(0)}
              className="stroke-slate-400 dark:stroke-slate-600"
              strokeWidth={1}
            />
          )}

          {/* Target dashed line */}
          <line
            x1={padL}
            y1={yPos(target)}
            x2={width - padR}
            y2={yPos(target)}
            className="stroke-slate-500 dark:stroke-slate-400"
            strokeWidth={1.25}
            strokeDasharray="5 4"
          />

          {/* Optional drawdown floor */}
          {showFloor && (
            <line
              x1={padL}
              y1={yPos(-drawdown)}
              x2={width - padR}
              y2={yPos(-drawdown)}
              className="stroke-red-600 dark:stroke-red-400"
              strokeWidth={1.25}
              strokeDasharray="4 4"
            />
          )}

          {/* Curves */}
          <path
            d={buildPath('conservative')}
            fill="none"
            className="stroke-amber-600 dark:stroke-amber-400"
            strokeWidth={1.75}
            strokeDasharray="4 3"
          />
          <path
            d={buildPath('optimistic')}
            fill="none"
            className="stroke-emerald-600 dark:stroke-emerald-400"
            strokeWidth={1.75}
            strokeDasharray="6 3"
          />
          <path
            d={buildPath('base')}
            fill="none"
            className="stroke-teal-700 dark:stroke-teal-400"
            strokeWidth={2.5}
          />

          {/* X-axis labels */}
          {points
            .filter((p, idx) => idx === 0 || idx === points.length - 1 || p.day % Math.max(1, Math.round(maxDay / 5)) === 0)
            .map((p) => (
              <text
                key={p.day}
                x={xPos(p.day)}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-500 dark:fill-slate-400 text-[15px] sm:text-[10px] font-mono tabular-nums"
              >
                D{p.day}
              </text>
            ))}

          {/* Interactive hover columns */}
          {points.map((p, idx) => {
            const x = xPos(p.day);
            const colW = plotW / Math.max(1, points.length - 1);
            return (
              <g key={p.day}>
                <rect
                  x={x - colW / 2}
                  y={padT}
                  width={colW}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIdx(idx)}
                  onFocus={() => setHoverIdx(idx)}
                />
                {hoverIdx === idx && (
                  <>
                    <line
                      x1={x}
                      y1={padT}
                      x2={x}
                      y2={padT + plotH}
                      className="stroke-slate-400 dark:stroke-slate-600"
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                    <circle cx={x} cy={yPos(p.base)} r={4} className="fill-teal-700 dark:fill-teal-400" />
                    <circle cx={x} cy={yPos(p.optimistic)} r={3.5} className="fill-emerald-600 dark:fill-emerald-400" />
                    <circle cx={x} cy={yPos(p.conservative)} r={3.5} className="fill-amber-600 dark:fill-amber-400" />
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
