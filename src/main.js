import "./styles.css";
import { formatDisplayNumber } from "./numbers.js";

const storageKey = "yadu-inventory-dashboard:preferences:v1";
const statusLabels = { out: "缺货", critical: "紧急", warning: "预警", ok: "正常", inactive: "无动销", unknown: "待观察" };
const nameCollator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });
const elements = {
  dashboard: document.querySelector("#dashboard"),
  loading: document.querySelector("#loading-state"),
  error: document.querySelector("#error-state"),
  errorMessage: document.querySelector("#error-message"),
  body: document.querySelector("#inventory-body"),
  search: document.querySelector("#search-input"),
  status: document.querySelector("#status-filter"),
  sort: document.querySelector("#sort-control"),
  clear: document.querySelector("#clear-filters"),
  result: document.querySelector("#result-count"),
  empty: document.querySelector("#table-empty"),
  tableWrap: document.querySelector(".table-wrap"),
  caption: document.querySelector("#table-caption"),
  export: document.querySelector("#export-button"),
  stockUpdated: document.querySelector("#stock-updated"),
  generatedAt: document.querySelector("#generated-at"),
  salesPeriod: document.querySelector("#sales-period"),
  dialog: document.querySelector("#sku-dialog"),
  dialogTitle: document.querySelector("#dialog-title"),
  dialogSubtitle: document.querySelector("#dialog-subtitle"),
  dialogMetrics: document.querySelector("#dialog-metrics"),
  dialogWarehouses: document.querySelector("#dialog-warehouse-body"),
  chart: document.querySelector("#stock-chart"),
  chartLoading: document.querySelector("#chart-loading"),
  chartEmpty: document.querySelector("#chart-empty"),
  trendCaption: document.querySelector("#trend-caption"),
  trendRange: document.querySelector("#trend-range"),
  toast: document.querySelector("#toast"),
};

let inventory = null;
let visibleRows = [];
let currentSku = null;
let chartController = null;
let chartRequest = 0;
let toastTimer = null;
let preferences = loadPreferences();

function loadPreferences() {
  const fallback = { sort: "sales", status: "all", trendDays: 30, pinned: [] };
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (!stored || typeof stored !== "object") return fallback;
    return {
      sort: ["sales", "name"].includes(stored.sort) ? stored.sort : "sales",
      status: ["all", "alerts", ...Object.keys(statusLabels)].includes(stored.status) ? stored.status : "all",
      trendDays: [7, 30, 90].includes(stored.trendDays) ? stored.trendDays : 30,
      pinned: Array.isArray(stored.pinned) ? stored.pinned.filter((code) => typeof code === "string").slice(0, 2000) : [],
    };
  } catch {
    return fallback;
  }
}

function savePreferences() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(preferences));
  } catch {
    return;
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  })[character]);
}

function formatQuantity(value) {
  return formatDisplayNumber(value);
}

function formatDateTime(value) {
  if (!value) return "暂无更新时间";
  const [date, time = ""] = value.split("T");
  return `${date}${time ? ` ${time.slice(0, 5)}` : ""}`;
}

function quantityClass(value, strong = false) {
  return `quantity${strong ? " quantity-strong" : ""}${Number(value) < 0 ? " quantity-negative" : ""}`;
}

function icon(name) {
  const paths = {
    pin: '<path d="m9 4 6 0 1 6 3 3v1H5v-1l3-3 1-6Z"/><path d="M12 14v7"/>',
    arrow: '<path d="m9 5 7 7-7 7"/>',
    up: '<path d="m6 15 6-6 6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">${paths[name]}</svg>`;
}

function renderStatusFilter() {
  const summary = inventory.summary;
  const options = [
    ["all", "全部", summary.total],
    ["alerts", "缺货与预警", summary.alerts],
    ["out", "缺货", summary.out],
    ["critical", "紧急", summary.critical],
    ["warning", "预警", summary.warning],
    ["ok", "正常", summary.ok],
    ["inactive", "无动销", summary.inactive],
    ["unknown", "待观察", summary.unknown],
  ];
  elements.status.innerHTML = options.map(([value, label, count]) => `<button class="filter-chip status-${value}" type="button" data-status="${value}"><span>${label}</span><b>${formatQuantity(count)}</b></button>`).join("");
}

function syncControls() {
  elements.status.querySelectorAll("[data-status]").forEach((button) => {
    const active = button.dataset.status === preferences.status;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  elements.sort.querySelectorAll("[data-sort]").forEach((button) => {
    const active = button.dataset.sort === preferences.sort;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function filteredAndSortedRows() {
  const query = elements.search.value.trim().toLocaleLowerCase("zh-CN");
  const pinnedOrder = new Map(preferences.pinned.map((code, index) => [code, index]));
  const rows = inventory.skus.filter((row) => {
    if (preferences.status === "alerts" && !["out", "critical", "warning"].includes(row.status)) return false;
    if (!["all", "alerts"].includes(preferences.status) && row.status !== preferences.status) return false;
    if (!query) return true;
    const text = [row.sku_code, row.item_code, row.item_name, row.properties, ...row.warehouses.map((stock) => stock.warehouse_name)].join(" ").toLocaleLowerCase("zh-CN");
    return text.includes(query);
  });
  return rows.sort((left, right) => {
    const leftPin = pinnedOrder.get(left.sku_code);
    const rightPin = pinnedOrder.get(right.sku_code);
    if (leftPin !== undefined || rightPin !== undefined) {
      if (leftPin === undefined) return 1;
      if (rightPin === undefined) return -1;
      return leftPin - rightPin;
    }
    if (preferences.sort === "name") return nameCollator.compare(left.sku_code, right.sku_code);
    const salesDifference = (right.sales_7 ?? -1) - (left.sales_7 ?? -1);
    return salesDifference || nameCollator.compare(left.sku_code, right.sku_code);
  });
}

function warehouseStockHtml(row) {
  if (!row.warehouses.length) return '<span class="muted-value">无分仓记录</span>';
  return `<div class="warehouse-stock">${row.warehouses.map((stock) => `<div class="warehouse-stock-line"><span title="${escapeHtml(stock.warehouse_name)}">${escapeHtml(stock.warehouse_name)}</span><b>${formatQuantity(stock.available_qty)}</b></div>`).join("")}</div>`;
}

function rowHtml(row, pinnedIndex, pinnedCount) {
  const pinned = pinnedIndex >= 0;
  const reorderControls = pinned ? `<div class="reorder-controls"><button class="icon-button move-button" type="button" data-move="${escapeHtml(row.sku_code)}" data-direction="-1" aria-label="上移 ${escapeHtml(row.sku_code)}" title="上移" ${pinnedIndex === 0 ? "disabled" : ""}>${icon("up")}</button><button class="icon-button move-button" type="button" data-move="${escapeHtml(row.sku_code)}" data-direction="1" aria-label="下移 ${escapeHtml(row.sku_code)}" title="下移" ${pinnedIndex === pinnedCount - 1 ? "disabled" : ""}>${icon("down")}</button></div>` : "";
  return `<tr class="${pinned ? "is-pinned" : ""}">
    <td><div class="row-controls">${reorderControls}<button class="icon-button pin-button ${pinned ? "is-active" : ""}" type="button" data-pin="${escapeHtml(row.sku_code)}" aria-pressed="${pinned}" aria-label="${pinned ? "取消置顶" : "置顶"} ${escapeHtml(row.sku_code)}" title="${pinned ? "取消置顶" : "置顶"}">${icon("pin")}</button></div></td>
    <td><button class="product-name sku-code" type="button" data-open="${escapeHtml(row.sku_code)}" title="查看 ${escapeHtml(row.sku_code)} 库存详情">${escapeHtml(row.sku_code)}</button></td>
    <td>${warehouseStockHtml(row)}</td>
    <td class="number ${quantityClass(row.actual_qty)}">${formatQuantity(row.actual_qty)}</td>
    <td class="number ${quantityClass(row.order_lock_qty)}">${formatQuantity(row.order_lock_qty)}</td>
    <td class="number ${quantityClass(row.available_qty, true)}">${formatQuantity(row.available_qty)}</td>
    <td class="number ${quantityClass(row.purchase_qty)}">${formatQuantity(row.purchase_qty)}</td>
    <td class="number"><div class="sales-cell"><strong>${formatQuantity(row.sales_7)}</strong><span>${row.sales_days ? `${row.sales_days} 天库存记录` : "暂无库存记录"}</span></div></td>
    <td class="number ${quantityClass(row.daily_sales)}">${formatQuantity(row.daily_sales)}</td>
    <td class="number">${row.days_cover == null ? '<span class="muted-value">—</span>' : `${formatQuantity(row.days_cover)} 天`}</td>
    <td><span class="status-badge status-${escapeHtml(row.status)}">${statusLabels[row.status] || "待观察"}</span></td>
    <td><button class="icon-button detail-button" type="button" data-open="${escapeHtml(row.sku_code)}" aria-label="查看 ${escapeHtml(row.sku_code)} 库存曲线" title="查看库存曲线">${icon("arrow")}</button></td>
  </tr>`;
}

function renderTable() {
  if (!inventory) return;
  syncControls();
  visibleRows = filteredAndSortedRows();
  const pinnedRows = visibleRows.filter((row) => preferences.pinned.includes(row.sku_code)).map((row) => row.sku_code);
  elements.body.innerHTML = visibleRows.map((row) => rowHtml(row, pinnedRows.indexOf(row.sku_code), pinnedRows.length)).join("");
  elements.result.textContent = `${visibleRows.length} 个 SKU`;
  elements.caption.textContent = `当前显示 ${visibleRows.length} 个，全部 ${inventory.skus.length} 个 SKU`;
  elements.empty.hidden = visibleRows.length > 0;
  elements.tableWrap.hidden = visibleRows.length === 0;
  elements.clear.hidden = !elements.search.value && preferences.status === "all";
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add("is-visible");
  toastTimer = window.setTimeout(() => elements.toast.classList.remove("is-visible"), 2800);
}

function togglePin(code) {
  const pinned = new Set(preferences.pinned);
  if (pinned.has(code)) pinned.delete(code);
  else pinned.add(code);
  preferences.pinned = [...pinned];
  savePreferences();
  renderTable();
  const button = [...elements.body.querySelectorAll("[data-pin]")].find((item) => item.dataset.pin === code);
  button?.focus();
}

function movePinned(code, direction) {
  const pinnedRows = visibleRows.filter((row) => preferences.pinned.includes(row.sku_code)).map((row) => row.sku_code);
  const currentIndex = pinnedRows.indexOf(code);
  const targetCode = pinnedRows[currentIndex + direction];
  if (currentIndex < 0 || !targetCode) return;
  const currentPosition = preferences.pinned.indexOf(code);
  const targetPosition = preferences.pinned.indexOf(targetCode);
  [preferences.pinned[currentPosition], preferences.pinned[targetPosition]] = [preferences.pinned[targetPosition], preferences.pinned[currentPosition]];
  savePreferences();
  renderTable();
  const button = [...elements.body.querySelectorAll("[data-move]")].find((item) => item.dataset.move === code && Number(item.dataset.direction) === direction);
  button?.focus();
}

function destroyChart() {
  chartRequest += 1;
  chartController?.destroy();
  chartController = null;
}

async function updateChart() {
  if (!currentSku) return;
  destroyChart();
  const request = chartRequest;
  const sku = currentSku;
  const days = preferences.trendDays;
  const rows = sku.trend.slice(-days);
  elements.trendRange.querySelectorAll("button").forEach((button) => {
    const active = Number(button.dataset.days) === days;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  elements.trendCaption.textContent = rows.length ? `所选范围内共 ${rows.length} 天库存记录` : "暂无记录";
  elements.chart.hidden = !rows.length;
  elements.chartLoading.hidden = !rows.length;
  elements.chartEmpty.hidden = rows.length > 0;
  if (!rows.length) return;
  try {
    const { renderStockChart } = await import("./chart.js");
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (request !== chartRequest || currentSku !== sku || !elements.dialog.open) return;
    chartController = renderStockChart(elements.chart, sku, days);
    chartController?.resize();
    elements.chartLoading.hidden = true;
  } catch (error) {
    if (request !== chartRequest || currentSku !== sku || !elements.dialog.open) return;
    console.error("库存曲线加载失败", error);
    elements.chartLoading.hidden = true;
    elements.chart.hidden = true;
    elements.chartEmpty.hidden = false;
    elements.chartEmpty.textContent = "库存曲线加载失败，请关闭详情后重试。";
  }
}

function openSku(code) {
  const sku = inventory.skus.find((row) => row.sku_code === code);
  if (!sku) return;
  currentSku = sku;
  elements.dialogTitle.textContent = sku.item_name || "未命名商品";
  elements.dialogSubtitle.textContent = [sku.sku_code, sku.item_code, sku.properties].filter(Boolean).join(" · ");
  const metrics = [
    { label: "实际库存", value: formatQuantity(sku.actual_qty), unit: "件" },
    { label: "可用库存", value: formatQuantity(sku.available_qty), unit: "件" },
    { label: "近 7 天估算销量", value: formatQuantity(sku.sales_7), unit: `${sku.sales_days} 天记录` },
    { label: "日均销量", value: formatQuantity(sku.daily_sales), unit: sku.days_cover == null ? "暂无法估算可售天数" : `预计可售 ${formatQuantity(sku.days_cover)} 天` },
  ];
  elements.dialogMetrics.innerHTML = metrics.map((metric) => `<div class="dialog-metric"><span>${metric.label}</span><strong>${metric.value}</strong><small>${metric.unit}</small></div>`).join("");
  elements.dialogWarehouses.innerHTML = sku.warehouses.length ? sku.warehouses.map((stock) => `<tr><td>${escapeHtml(stock.warehouse_name)}</td><td class="number">${formatQuantity(stock.actual_qty)}</td><td class="number">${formatQuantity(stock.order_lock_qty)}</td><td class="number ${quantityClass(stock.available_qty, true)}">${formatQuantity(stock.available_qty)}</td><td class="number">${formatQuantity(stock.purchase_qty)}</td></tr>`).join("") : '<tr><td colspan="5" class="muted-value">暂无分仓库存记录</td></tr>';
  elements.chartEmpty.textContent = "还没有库存曲线记录，后续每日更新后会逐步形成。";
  elements.dialog.showModal();
  document.body.style.overflow = "hidden";
  requestAnimationFrame(updateChart);
}

async function exportWorkbook() {
  if (!visibleRows.length) {
    showToast("当前没有可导出的 SKU");
    return;
  }
  const originalContent = elements.export.innerHTML;
  elements.export.disabled = true;
  elements.export.textContent = "正在生成 Excel…";
  try {
    const { downloadInventoryWorkbook } = await import("./export.js");
    await downloadInventoryWorkbook(visibleRows, inventory);
    showToast(`已下载 ${visibleRows.length} 个 SKU 的库存 Excel`);
  } catch (error) {
    console.error("Excel 导出失败", error);
    showToast("Excel 生成失败，请稍后重试");
  } finally {
    elements.export.innerHTML = originalContent;
    elements.export.disabled = false;
  }
}

async function loadInventory() {
  elements.loading.hidden = false;
  elements.error.hidden = true;
  elements.dashboard.hidden = true;
  elements.export.disabled = true;
  try {
    const response = await fetch(new URL("data/inventory.json", document.baseURI), { cache: "no-cache" });
    if (!response.ok) throw new Error(`数据请求返回 ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data.skus) || !Array.isArray(data.warehouses) || !data.summary) throw new Error("数据格式不完整");
    inventory = data;
    elements.stockUpdated.textContent = `库存更新于 ${formatDateTime(data.stock_updated_at)}`;
    elements.generatedAt.textContent = `页面数据生成于 ${formatDateTime(data.generated_at)}`;
    elements.salesPeriod.textContent = `销量估算范围：${data.sales_start} 至 ${data.sales_end}`;
    renderStatusFilter();
    renderTable();
    elements.dashboard.hidden = false;
    elements.export.disabled = false;
  } catch (error) {
    console.error("库存数据加载失败", error);
    elements.errorMessage.textContent = `${error.message}。请确认数据文件已发布后再试。`;
    elements.error.hidden = false;
  } finally {
    elements.loading.hidden = true;
  }
}

elements.body.addEventListener("click", (event) => {
  const move = event.target.closest("[data-move]");
  if (move && !move.disabled) {
    movePinned(move.dataset.move, Number(move.dataset.direction));
    return;
  }
  const pin = event.target.closest("[data-pin]");
  if (pin) {
    togglePin(pin.dataset.pin);
    return;
  }
  const open = event.target.closest("[data-open]");
  if (open) openSku(open.dataset.open);
});
elements.search.addEventListener("input", renderTable);
elements.status.addEventListener("click", (event) => {
  const button = event.target.closest("[data-status]");
  if (!button) return;
  preferences.status = button.dataset.status;
  savePreferences();
  renderTable();
});
elements.sort.addEventListener("click", (event) => {
  const button = event.target.closest("[data-sort]");
  if (!button) return;
  preferences.sort = button.dataset.sort;
  savePreferences();
  renderTable();
});
elements.clear.addEventListener("click", () => {
  elements.search.value = "";
  preferences.status = "all";
  savePreferences();
  renderTable();
  elements.search.focus();
});
elements.export.addEventListener("click", exportWorkbook);
document.querySelector("#retry-button").addEventListener("click", loadInventory);
document.querySelector("#dialog-close").addEventListener("click", () => elements.dialog.close());
elements.dialog.addEventListener("click", (event) => {
  if (event.target === elements.dialog) elements.dialog.close();
});
elements.dialog.addEventListener("close", () => {
  document.body.style.overflow = "";
  currentSku = null;
  destroyChart();
});
elements.trendRange.addEventListener("click", (event) => {
  const button = event.target.closest("[data-days]");
  if (!button) return;
  preferences.trendDays = Number(button.dataset.days);
  savePreferences();
  updateChart();
});

loadInventory();
