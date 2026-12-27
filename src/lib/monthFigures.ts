// What a month comes to, worked out in one place. Pure: no queries, no React,
// so the month page and the invoice window can never show different sums.

/** The parts of a time entry the money depends on. */
export interface BillableEntry {
  duration: number | string | null;
  hourly_rate: number | string | null;
  is_billable: boolean;
  is_running: boolean;
}

export interface MonthFigures {
  /** Every finished hour, billable or not. */
  hours: number;
  billableHours: number;
  /** Billable hours per rate, highest rate first. Usually one row. */
  rates: { rate: number; hours: number }[];
  gross: number;
  discountPercent: number;
  discountAmount: number;
  /** Before VAT, after the discount: what the tax invoice's subtotal should be. */
  net: number;
  vatRate: number;
  vat: number;
  total: number;
}

/** Money to two decimals, halves rounded up like the database's own columns. */
export function money(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function monthFigures(
  entries: BillableEntry[],
  discountPercent: number,
  vatRate: number,
): MonthFigures {
  const finished = entries.filter((e) => !e.is_running);
  const byRate = new Map<number, number>();
  let hours = 0;
  let billableHours = 0;
  let gross = 0;
  for (const e of finished) {
    const h = Number(e.duration ?? 0);
    hours += h;
    if (!e.is_billable) continue;
    const rate = Number(e.hourly_rate ?? 0);
    billableHours += h;
    gross += h * rate;
    byRate.set(rate, (byRate.get(rate) ?? 0) + h);
  }
  gross = money(gross);
  const discountAmount = money((gross * discountPercent) / 100);
  const net = money(gross - discountAmount);
  const vat = money((net * vatRate) / 100);
  return {
    hours: money(hours),
    billableHours: money(billableHours),
    rates: [...byRate.entries()]
      .map(([rate, h]) => ({ rate, hours: money(h) }))
      .sort((a, b) => b.rate - a.rate),
    gross,
    discountPercent,
    discountAmount,
    net,
    vatRate,
    vat,
    total: money(net + vat),
  };
}
