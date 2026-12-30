/**
 * Zero-dependency, theme-aware SVG renderer for Mermaid `xychart-beta` blocks.
 * Supports titles, category axes, numeric axes, bar/line series, and the
 * `horizontal` modifier for readable long category labels on narrow screens.
 */

import { cloneElement, useState, type ReactElement, type SVGProps } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { parseXyChart, type XyChartData } from "./xyChartParser";

const WIDTH = 920;
const TICK_INTERVALS = 6;

function chartTicks(min: number, max: number): number[] {
  const step = (max - min) / TICK_INTERVALS;
  return Array.from({ length: TICK_INTERVALS + 1 }, (_, index) => min + step * index);
}

function formatTick(value: number, range: number): string {
  if (Math.abs(range) >= 200) return Math.round(value).toLocaleString("en-US");
  if (Math.abs(range) >= 20) return String(Number(value.toFixed(1)));
  return String(Number(value.toFixed(2)));
}

function formatValue(value: number): string {
  return Number.isInteger(value)
    ? value.toLocaleString("en-US")
    : String(Number(value.toFixed(2)));
}

function wrapLabel(label: string, maxChars: number): string[] {
  const words = label.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (`${current} ${word}`.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [label];
}

function renderChartSvg(chart: XyChartData): ReactElement<SVGProps<SVGSVGElement>> {
  const ticks = chartTicks(chart.yMin, chart.yMax);
  const range = chart.yMax - chart.yMin;
  const barSeries = chart.series.filter((series) => series.kind === "bar");
  const lineSeries = chart.series.filter((series) => series.kind === "line");
  const labelSeries = barSeries[0] ?? chart.series[0];
  const categories = chart.xLabels.length;

  const titleTop = chart.title ? 30 : 0;

  if (chart.horizontal) {
    const left = Math.min(
      300,
      Math.max(140, Math.max(...chart.xLabels.map((label) => label.length)) * 6.4 + 28),
    );
    const right = 84;
    const top = titleTop + 18;
    const rowHeight = 42;
    const plotLeft = left;
    const plotRight = WIDTH - right;
    const plotTop = top;
    const plotBottom = top + categories * rowHeight;
    const height = plotBottom + 58;
    const xFor = (value: number) =>
      plotLeft + ((value - chart.yMin) / range) * (plotRight - plotLeft);
    const zeroValue = Math.max(chart.yMin, Math.min(0, chart.yMax));
    const zeroX = xFor(zeroValue);

    return (
      <svg
        role="img"
        aria-label={chart.title ?? "Bar and line chart"}
        viewBox={`0 0 ${WIDTH} ${height}`}
        className="mx-auto h-auto max-w-full"
        style={{ minWidth: 700 }}
      >
        {chart.title && (
          <text
            x={WIDTH / 2}
            y={21}
            textAnchor="middle"
            fill="var(--foreground)"
            fontSize={14}
            fontWeight={600}
            fontFamily="var(--font-sans)"
          >
            {chart.title}
          </text>
        )}

        {chart.xLabels.map((_, index) => (
          <rect
            key={`row-${index}`}
            x={plotLeft}
            y={plotTop + index * rowHeight}
            width={plotRight - plotLeft}
            height={rowHeight}
            fill="var(--secondary)"
            fillOpacity={index % 2 === 0 ? 0.28 : 0}
          />
        ))}

        {ticks.map((tick) => {
          const x = xFor(tick);
          return (
            <g key={`tick-${tick}`}>
              <line
                x1={x}
                y1={plotTop}
                x2={x}
                y2={plotBottom}
                stroke="var(--border)"
                strokeWidth={1}
                strokeDasharray={tick === chart.yMin ? undefined : "3 4"}
              />
              <text
                x={x}
                y={plotBottom + 18}
                textAnchor="middle"
                fill="var(--muted-foreground)"
                fontSize={10.5}
                fontFamily="var(--font-mono)"
              >
                {formatTick(tick, range)}
              </text>
            </g>
          );
        })}

        {chart.xLabels.map((label, index) => (
          <text
            key={`label-${index}`}
            x={plotLeft - 12}
            y={plotTop + index * rowHeight + rowHeight / 2 + 4}
            textAnchor="end"
            fill="var(--foreground)"
            fontSize={11.5}
            fontFamily="var(--font-sans)"
          >
            {label}
          </text>
        ))}

        {barSeries.map((series, seriesIndex) =>
          series.values.map((value, index) => {
            const valueX = xFor(value);
            const barX = Math.min(zeroX, valueX);
            const barWidth = Math.abs(valueX - zeroX);
            if (barWidth <= 0) return null;
            return (
              <rect
                key={`bar-${seriesIndex}-${index}`}
                x={barX}
                y={plotTop + index * rowHeight + (rowHeight - 18) / 2}
                width={barWidth}
                height={18}
                rx={4}
                fill={seriesIndex === 0 ? "var(--chart-1)" : "var(--chart-2)"}
                fillOpacity={0.9}
              />
            );
          }),
        )}

        {lineSeries.map((series, seriesIndex) => {
          const points = series.values
            .map(
              (value, index) =>
                `${xFor(value)},${plotTop + index * rowHeight + rowHeight / 2}`,
            )
            .join(" ");
          return (
            <g key={`line-${seriesIndex}`}>
              <polyline
                points={points}
                fill="none"
                stroke="var(--chart-5)"
                strokeWidth={2.25}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {series.values.map((value, index) => (
                <circle
                  key={`point-${seriesIndex}-${index}`}
                  cx={xFor(value)}
                  cy={plotTop + index * rowHeight + rowHeight / 2}
                  r={3.5}
                  fill="var(--chart-5)"
                  stroke="var(--card)"
                  strokeWidth={1.5}
                />
              ))}
            </g>
          );
        })}

        {labelSeries?.values.map((value, index) => (
          <text
            key={`value-${index}`}
            x={xFor(value) + 6}
            y={plotTop + index * rowHeight + rowHeight / 2 + 4}
            fill="var(--foreground)"
            fontSize={10.5}
            fontWeight={500}
            fontFamily="var(--font-mono)"
            paintOrder="stroke"
            stroke="var(--card)"
            strokeWidth={3}
          >
            {formatValue(value)}
          </text>
        ))}

        {chart.yTitle && (
          <text
            x={(plotLeft + plotRight) / 2}
            y={height - 12}
            textAnchor="middle"
            fill="var(--muted-foreground)"
            fontSize={11}
            fontFamily="var(--font-sans)"
          >
            {chart.yTitle}
          </text>
        )}
      </svg>
    );
  }

  const wrappedLabels = chart.xLabels.map((label) => wrapLabel(label, 14));
  const maxLabelLines = Math.max(1, ...wrappedLabels.map((lines) => lines.length));
  const plotLeft = 64;
  const plotRight = WIDTH - 28;
  const plotTop = titleTop + 18;
  const plotHeight = 300;
  const plotBottom = plotTop + plotHeight;
  const height =
    plotBottom + 24 + maxLabelLines * 14 + (chart.yTitle ? 22 : 8);
  const bandWidth = (plotRight - plotLeft) / categories;
  const barWidth = Math.min(40, bandWidth * 0.5);
  const yFor = (value: number) =>
    plotBottom - ((value - chart.yMin) / range) * plotHeight;
  const zeroValue = Math.max(chart.yMin, Math.min(0, chart.yMax));
  const zeroY = yFor(zeroValue);

  return (
    <svg
      role="img"
      aria-label={chart.title ?? "Bar and line chart"}
      viewBox={`0 0 ${WIDTH} ${height}`}
      className="mx-auto h-auto max-w-full"
      style={{ minWidth: 640 }}
    >
      {chart.title && (
        <text
          x={WIDTH / 2}
          y={21}
          textAnchor="middle"
          fill="var(--foreground)"
          fontSize={14}
          fontWeight={600}
          fontFamily="var(--font-sans)"
        >
          {chart.title}
        </text>
      )}

      {ticks.map((tick) => {
        const y = yFor(tick);
        return (
          <g key={`tick-${tick}`}>
            <line
              x1={plotLeft}
              y1={y}
              x2={plotRight}
              y2={y}
              stroke="var(--border)"
              strokeWidth={1}
              strokeDasharray={tick === chart.yMin ? undefined : "3 4"}
            />
            <text
              x={plotLeft - 10}
              y={y + 3.5}
              textAnchor="end"
              fill="var(--muted-foreground)"
              fontSize={10.5}
              fontFamily="var(--font-mono)"
            >
              {formatTick(tick, range)}
            </text>
          </g>
        );
      })}

      {chart.yTitle && (
        <text
          x={16}
          y={(plotTop + plotBottom) / 2}
          textAnchor="middle"
          transform={`rotate(-90 16 ${(plotTop + plotBottom) / 2})`}
          fill="var(--muted-foreground)"
          fontSize={11}
          fontFamily="var(--font-sans)"
        >
          {chart.yTitle}
        </text>
      )}

      {chart.xLabels.map((_, index) =>
        wrappedLabels[index].map((line, lineIndex) => (
          <text
            key={`label-${index}-${lineIndex}`}
            x={plotLeft + (index + 0.5) * bandWidth}
            y={plotBottom + 16 + lineIndex * 14}
            textAnchor="middle"
            fill="var(--foreground)"
            fontSize={10.5}
            fontFamily="var(--font-sans)"
          >
            {line}
          </text>
        )),
      )}

      {barSeries.map((series, seriesIndex) =>
        series.values.map((value, index) => {
          const valueY = yFor(value);
          const barY = Math.min(zeroY, valueY);
          const barHeight = Math.abs(valueY - zeroY);
          if (barHeight <= 0) return null;
          const centerX = plotLeft + (index + 0.5) * bandWidth;
          return (
            <rect
              key={`bar-${seriesIndex}-${index}`}
              x={centerX - barWidth / 2}
              y={barY}
              width={barWidth}
              height={barHeight}
              rx={4}
              fill={seriesIndex === 0 ? "var(--chart-1)" : "var(--chart-2)"}
              fillOpacity={0.9}
            />
          );
        }),
      )}

      {lineSeries.map((series, seriesIndex) => {
        const points = series.values
          .map(
            (value, index) =>
              `${plotLeft + (index + 0.5) * bandWidth},${yFor(value)}`,
          )
          .join(" ");
        return (
          <g key={`line-${seriesIndex}`}>
            <polyline
              points={points}
              fill="none"
              stroke="var(--chart-5)"
              strokeWidth={2.25}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {series.values.map((value, index) => (
              <circle
                key={`point-${seriesIndex}-${index}`}
                cx={plotLeft + (index + 0.5) * bandWidth}
                cy={yFor(value)}
                r={3.5}
                fill="var(--chart-5)"
                stroke="var(--card)"
                strokeWidth={1.5}
              />
            ))}
          </g>
        );
      })}

      {labelSeries?.values.map((value, index) => (
        <text
          key={`value-${index}`}
          x={plotLeft + (index + 0.5) * bandWidth}
          y={yFor(value) - 7}
          textAnchor="middle"
          fill="var(--foreground)"
          fontSize={10}
          fontWeight={500}
          fontFamily="var(--font-mono)"
          paintOrder="stroke"
          stroke="var(--card)"
          strokeWidth={3}
        >
          {formatValue(value)}
        </text>
      ))}
    </svg>
  );
}

export function XyChart({ source }: { source: string }) {
  const [open, setOpen] = useState(false);
  const chart = parseXyChart(source);

  if (!chart) {
    return (
      <pre className="my-4 overflow-x-auto rounded-lg border border-border bg-secondary/70 p-4 font-mono text-xs leading-6 text-foreground">
        <code>{source}</code>
      </pre>
    );
  }

  const svgElement = renderChartSvg(chart);
  const diagramLabel = chart.title ?? "Chart";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <figure className="my-6 overflow-x-auto rounded-xl border border-border bg-card p-4 shadow-2xs">
        <button
          type="button"
          className="block w-full cursor-zoom-in rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          onClick={() => setOpen(true)}
          aria-label={`Open chart: ${diagramLabel}`}
        >
          {svgElement}
        </button>
      </figure>
      <DialogContent className="max-w-[calc(100vw-2rem)] overflow-auto bg-card p-4 sm:p-6">
        <DialogTitle className="mb-4 text-foreground">{diagramLabel}</DialogTitle>
        {cloneElement(svgElement, {
          className: "mx-auto h-auto w-full",
          style: { minWidth: Math.min(720, chart.horizontal ? 700 : 640) },
        })}
      </DialogContent>
    </Dialog>
  );
}
