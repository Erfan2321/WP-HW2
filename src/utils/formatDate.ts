const PERSIAN_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('fa-IR', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatReviewDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return 'نامشخص';
  }
  return PERSIAN_DATE_TIME_FORMATTER.format(date);
}
