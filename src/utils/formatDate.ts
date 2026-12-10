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

export function formatDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return '۰ ثانیه';
  }
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const parts: string[] = [];
  if (hours > 0) {
    parts.push(`${hours} ساعت`);
  }
  if (minutes > 0) {
    parts.push(`${minutes} دقیقه`);
  }
  if (seconds > 0 || parts.length === 0) {
    parts.push(`${seconds} ثانیه`);
  }
  return parts.join(' و ');
}
