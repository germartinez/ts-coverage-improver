const dateTime = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });

export function formatPercent(value: number): string {
  return percent.format(value / 100);
}

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}
