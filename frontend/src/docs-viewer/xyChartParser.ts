export interface XyChartSeries {
  kind: "bar" | "line";
  values: number[];
  label?: string;
}

export interface XyChartData {
  title?: string;
  xLabels: string[];
  yTitle?: string;
  yMin: number;
  yMax: number;
  horizontal: boolean;
  series: XyChartSeries[];
}

function cleanLabel(raw: string): string {
  return raw.trim().replace(/^["']|["']$/g, "");
}

function parseValues(raw: string): number[] | null {
  const values = raw.split(",").map((part) => {
    const token = cleanLabel(part);
    if (!token) return Number.NaN;
    return Number(token);
  });
  return values.length > 0 && values.every(Number.isFinite) ? values : null;
}

export function parseXyChart(source: string): XyChartData | null {
  const lines = source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("%%"));

  if (lines.length === 0) return null;
  const header = lines[0].match(/^xychart-beta(?:\s+(horizontal))?$/i);
  if (!header) return null;

  let title: string | undefined;
  let xLabels: string[] = [];
  let yTitle: string | undefined;
  let yMinRaw: number | undefined;
  let yMaxRaw: number | undefined;
  const series: XyChartSeries[] = [];

  for (const line of lines.slice(1)) {
    let match = line.match(/^title\s+(.+)$/i);
    if (match) {
      title = cleanLabel(match[1]);
      continue;
    }

    match = line.match(/^x-axis\s+(?:"([^"]*)"\s+)?\[(.+)\]$/i);
    if (match) {
      xLabels = match[2]
        .split(",")
        .map(cleanLabel)
        .filter(Boolean);
      continue;
    }

    match = line.match(
      /^y-axis\s+(?:"([^"]*)"\s+)?(-?\d+(?:\.\d+)?)\s*-->\s*(-?\d+(?:\.\d+)?)$/i,
    );
    if (match) {
      yTitle = match[1] ? cleanLabel(match[1]) : undefined;
      yMinRaw = Number(match[2]);
      yMaxRaw = Number(match[3]);
      continue;
    }

    match = line.match(/^(bar|line)\s+(?:"([^"]*)"\s+)?\[(.+)\]$/i);
    if (match) {
      const values = parseValues(match[3]);
      if (!values) return null;
      series.push({
        kind: match[1].toLowerCase() as "bar" | "line",
        values,
        label: match[2] ? cleanLabel(match[2]) : undefined,
      });
    }
  }

  if (series.length === 0) return null;
  const count = Math.max(xLabels.length, ...series.map((s) => s.values.length));
  if (count === 0) return null;

  const allValues = series.flatMap((s) => s.values);
  const yMin = yMinRaw ?? Math.min(0, ...allValues);
  const yMax = yMaxRaw ?? Math.max(...allValues);
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMax <= yMin) return null;

  return {
    title,
    xLabels: Array.from({ length: count }, (_, index) => xLabels[index] ?? `#${index + 1}`),
    yTitle,
    yMin,
    yMax,
    horizontal: Boolean(header[1]),
    series,
  };
}
