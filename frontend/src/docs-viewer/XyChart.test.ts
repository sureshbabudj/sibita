import { describe, expect, it } from "vitest";
import { parseXyChart } from "./xyChartParser";

const throughput = `xychart-beta
    title "Throughput by Load Profile (req/s)"
    x-axis ["64M/0.5C 200VU", "128M/1C 200VU", "80M/1C 1500VU (OOM)"]
    y-axis "Throughput (req/s)" 0 --> 900
    bar [368.5, 758.4, 0]
    line [368.5, 758.4, 0]`;

describe("parseXyChart", () => {
  it("parses titles, axes, and bar/line series", () => {
    expect(parseXyChart(throughput)).toEqual({
      title: "Throughput by Load Profile (req/s)",
      xLabels: ["64M/0.5C 200VU", "128M/1C 200VU", "80M/1C 1500VU (OOM)"],
      yTitle: "Throughput (req/s)",
      yMin: 0,
      yMax: 900,
      horizontal: false,
      series: [
        { kind: "bar", values: [368.5, 758.4, 0], label: undefined },
        { kind: "line", values: [368.5, 758.4, 0], label: undefined },
      ],
    });
  });

  it("supports the horizontal modifier and named series", () => {
    const chart = parseXyChart(`xychart-beta horizontal
    x-axis ["A", "B"]
    y-axis 0 --> 90
    bar "Peak" [33.17, 74.95]`);

    expect(chart).toMatchObject({
      horizontal: true,
      yMin: 0,
      yMax: 90,
      series: [{ kind: "bar", label: "Peak", values: [33.17, 74.95] }],
    });
  });

  it("returns null for malformed or unsupported input", () => {
    expect(parseXyChart("not a chart")).toBeNull();
    expect(parseXyChart("xychart-beta\n  bar [not, numbers]")).toBeNull();
    expect(parseXyChart("xychart-beta\n  y-axis 0 --> 0\n  bar [1, 2]")).toBeNull();
  });
});
