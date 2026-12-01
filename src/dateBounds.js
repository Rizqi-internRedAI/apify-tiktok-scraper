/**
 * dateFrom / dateTo are read as WIB (UTC+7, no daylight saving): the audience
 * and every consumer of this actor count days in Indonesian time, and a UTC
 * day pulled in posts from the day before and after the chosen range.
 */
const WIB_OFFSET = '+07:00';
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_WITHOUT_OFFSET = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/**
 * Parse a date boundary into epoch milliseconds.
 * 'YYYY-MM-DD' is a WIB calendar day (endOfDay extends it to 23:59:59.999 WIB),
 * a datetime without an offset is WIB time, and a datetime with 'Z' or an
 * offset is honored as given. Returns null when the value is empty.
 */
export function parseDateBound(value, { endOfDay = false } = {}) {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;

  let text = trimmed;
  if (DATE_ONLY.test(trimmed)) {
    text = `${trimmed}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}${WIB_OFFSET}`;
  } else if (DATETIME_WITHOUT_OFFSET.test(trimmed)) {
    text = `${trimmed.replace(' ', 'T')}${WIB_OFFSET}`;
  }

  const ms = new Date(text).getTime();
  if (Number.isNaN(ms)) {
    throw new Error(`Invalid date: "${trimmed}". Use YYYY-MM-DD or an ISO datetime string.`);
  }
  return ms;
}
