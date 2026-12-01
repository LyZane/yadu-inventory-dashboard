import ExcelJS from "exceljs";

const statusLabels = {
  out: "缺货",
  critical: "紧急",
  warning: "预警",
  ok: "正常",
  inactive: "无动销",
  unknown: "待观察",
};

function styleSheet(sheet, widths) {
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: widths.length } };
  sheet.columns.forEach((column, index) => { column.width = widths[index]; });
  const header = sheet.getRow(1);
  header.height = 24;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF155EEF" } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = { bottom: { style: "thin", color: { argb: "FF004EEB" } } };
  });
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    row.height = 21;
    row.eachCell((cell) => {
      cell.font = { size: 10, color: { argb: "FF344054" } };
      cell.alignment = { vertical: "middle" };
      cell.border = { bottom: { style: "hair", color: { argb: "FFE4E7EC" } } };
    });
  });
}

export async function downloadInventoryWorkbook(rows, inventory) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "亚都库存看板";
  workbook.created = new Date();
  const totalSheet = workbook.addWorksheet("库存总览");
  totalSheet.columns = [
    { header: "SKU", key: "sku" }, { header: "款式编码", key: "itemCode" },
    { header: "商品名称", key: "name" }, { header: "规格", key: "properties" },
    { header: "启用状态", key: "enabled" }, { header: "实际库存", key: "actual" },
    { header: "订单占有", key: "locked" }, { header: "可用库存", key: "available" },
    { header: "采购在途", key: "purchase" }, { header: "近7天估算销量", key: "sales" },
    { header: "销量计算天数", key: "salesDays" }, { header: "日均销量", key: "daily" },
    { header: "预计可售天数", key: "cover" }, { header: "库存状态", key: "status" },
    { header: "库存更新时间", key: "updated" },
  ];
  rows.forEach((row) => totalSheet.addRow({
    sku: row.sku_code,
    itemCode: row.item_code || "",
    name: row.item_name || "未命名商品",
    properties: row.properties || "",
    enabled: row.enabled ? "启用" : "停用",
    actual: row.actual_qty,
    locked: row.order_lock_qty,
    available: row.available_qty,
    purchase: row.purchase_qty,
    sales: row.sales_7,
    salesDays: row.sales_days,
    daily: row.daily_sales,
    cover: row.days_cover,
    status: statusLabels[row.status] || row.status,
    updated: row.fetched_at ? row.fetched_at.replace("T", " ") : "",
  }));
  styleSheet(totalSheet, [24, 20, 34, 26, 11, 13, 13, 13, 13, 17, 16, 13, 16, 12, 21]);
  [10, 12, 13].forEach((index) => { totalSheet.getColumn(index).numFmt = "0.00"; });

  const warehouseSheet = workbook.addWorksheet("分仓库存");
  warehouseSheet.columns = [
    { header: "SKU", key: "sku" }, { header: "商品名称", key: "name" },
    { header: "规格", key: "properties" }, { header: "仓库", key: "warehouse" },
    { header: "实际库存", key: "actual" }, { header: "订单占有", key: "locked" },
    { header: "可用库存", key: "available" }, { header: "采购在途", key: "purchase" },
  ];
  rows.forEach((row) => {
    row.warehouses.forEach((warehouse) => warehouseSheet.addRow({
      sku: row.sku_code,
      name: row.item_name || "未命名商品",
      properties: row.properties || "",
      warehouse: warehouse.warehouse_name,
      actual: warehouse.actual_qty,
      locked: warehouse.order_lock_qty,
      available: warehouse.available_qty,
      purchase: warehouse.purchase_qty,
    }));
  });
  styleSheet(warehouseSheet, [24, 34, 26, 24, 14, 14, 14, 14]);

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `亚都全仓库存_${inventory.sales_end}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
