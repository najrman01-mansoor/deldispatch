const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toValidDate(input?: Date | number | string): Date {
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? new Date() : input;
  }
  if (typeof input === 'number' || typeof input === 'string') {
    const parsed = new Date(input);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }
  return new Date();
}

/**
 * Formats a timestamp as ISO-8601 in Indian Standard Time (Asia/Kolkata, +05:30),
 * e.g. "2026-12-14T19:55:54.161+05:30".
 */
export function getIstIsoString(input?: Date | number | string): string {
  const date = toValidDate(input);
  const istShifted = new Date(date.getTime() + IST_OFFSET_MS);

  const year = istShifted.getUTCFullYear();
  const month = String(istShifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(istShifted.getUTCDate()).padStart(2, '0');
  const hours = String(istShifted.getUTCHours()).padStart(2, '0');
  const minutes = String(istShifted.getUTCMinutes()).padStart(2, '0');
  const seconds = String(istShifted.getUTCSeconds()).padStart(2, '0');
  const ms = String(istShifted.getUTCMilliseconds()).padStart(3, '0');

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}.${ms}+05:30`;
}

/**
 * Returns the calendar date (YYYY-MM-DD) in Indian Standard Time (Asia/Kolkata).
 */
export function getIstDateInputValue(input?: Date | number | string): string {
  return getIstIsoString(input).slice(0, 10);
}

/**
 * Formats any ISO date/timestamp for human display in 24-hour IST.
 */
export function formatIstDisplayDateTime(input?: string | null): string {
  if (!input) return '';
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) return String(input);

  try {
    const formatted = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(parsed);
    return `${formatted} IST`;
  } catch {
    return getIstIsoString(parsed);
  }
}
