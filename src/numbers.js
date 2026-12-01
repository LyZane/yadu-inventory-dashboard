const formatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });

export function roundedDisplayValue(value) {
  if (value == null) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  if (numeric > 0 && numeric < 1) return 1;
  const rounded = Math.round(numeric);
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatDisplayNumber(value) {
  const rounded = roundedDisplayValue(value);
  return rounded == null ? "—" : formatter.format(rounded);
}
