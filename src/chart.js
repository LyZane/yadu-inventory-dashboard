import { init, use } from "echarts/core";
import { LineChart } from "echarts/charts";
import { DataZoomInsideComponent, GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { formatDisplayNumber } from "./numbers.js";

use([LineChart, GridComponent, LegendComponent, TooltipComponent, DataZoomInsideComponent, CanvasRenderer]);

export function renderStockChart(element, sku, days) {
  const rows = sku.trend.slice(-days);
  if (!rows.length) return null;
  const chart = init(element, null, { renderer: "canvas" });
  chart.setOption({
    animationDuration: 350,
    color: ["#155eef", "#12b76a"],
    grid: { left: 18, right: 20, top: 48, bottom: 18, containLabel: true },
    legend: { top: 4, right: 8, itemWidth: 16, itemHeight: 3, icon: "roundRect", textStyle: { color: "#667085", fontSize: 11 } },
    tooltip: {
      trigger: "axis",
      backgroundColor: "rgba(16, 24, 40, .94)",
      borderWidth: 0,
      padding: [10, 12],
      textStyle: { color: "#fff", fontSize: 11 },
      valueFormatter: (value) => value == null ? "无记录" : `${formatDisplayNumber(value)} 件`,
    },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: rows.map((row) => row.date),
      axisLine: { lineStyle: { color: "#e4e7ec" } },
      axisTick: { show: false },
      axisLabel: { color: "#98a2b3", fontSize: 10, margin: 12, formatter: (value) => value.slice(5).replace("-", "/") },
    },
    yAxis: {
      type: "value",
      scale: true,
      splitNumber: 4,
      axisLabel: { color: "#98a2b3", fontSize: 10, formatter: (value) => formatDisplayNumber(value) },
      splitLine: { lineStyle: { color: "#eef0f3", type: "dashed" } },
    },
    dataZoom: rows.length > 30 ? [{ type: "inside", start: 0, end: 100, zoomOnMouseWheel: false }] : [],
    series: [
      {
        name: "实际库存",
        type: "line",
        data: rows.map((row) => row.actual_qty),
        showSymbol: rows.length <= 14,
        symbol: "circle",
        symbolSize: 6,
        lineStyle: { width: 2.5 },
        itemStyle: { borderColor: "#fff", borderWidth: 2 },
        emphasis: { focus: "series" },
        connectNulls: false,
      },
      {
        name: "可用库存",
        type: "line",
        data: rows.map((row) => row.available_qty),
        showSymbol: rows.length <= 14,
        symbol: "circle",
        symbolSize: 6,
        lineStyle: { width: 2 },
        itemStyle: { borderColor: "#fff", borderWidth: 2 },
        areaStyle: { color: "rgba(18, 183, 106, .055)" },
        emphasis: { focus: "series" },
        connectNulls: false,
      },
    ],
  });
  const observer = new ResizeObserver(() => chart.resize());
  observer.observe(element);
  return {
    resize() {
      chart.resize();
    },
    destroy() {
      observer.disconnect();
      chart.dispose();
    },
  };
}
