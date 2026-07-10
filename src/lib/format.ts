/** Minutes → "Xh YYm" (unsigned). */
export function formatMinutes(mins: number): string {
  const abs = Math.abs(Math.round(mins));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

/** Minutes → signed balance "+Xh YYm" / "−Xh YYm" / "0h 00m". */
export function formatBalance(mins: number): string {
  const rounded = Math.round(mins);
  if (rounded === 0) return "0h 00m";
  const sign = rounded > 0 ? "+" : "−";
  return `${sign}${formatMinutes(rounded)}`;
}

/** 'YYYY-MM-DD' → "Wed 15 Jul 2026" (en-GB), rendered in a stable way. */
export function formatDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
