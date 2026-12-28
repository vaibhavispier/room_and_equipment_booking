import { AppError } from './AppError.js';
import { formatInTimeZone } from './intervals.js';

function parseDateParts(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return { year: y, month: m, day: d };
}

function parseTimeParts(timeStr) {
  const [hh, mm] = timeStr.split(':').map(Number);
  return { hour: hh, minute: mm };
}

function getIsoDayOfWeek(dateStr) {
  const { year, month, day } = parseDateParts(dateStr);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return utcDay === 0 ? 7 : utcDay;
}

function addDaysToDateStr(dateStr, days) {
  const { year, month, day } = parseDateParts(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDays(startDateStr, endDateStr) {
  const a = parseDateParts(startDateStr);
  const b = parseDateParts(endDateStr);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / 86400000);
}

function startOfIsoWeekDateStr(dateStr) {
  return addDaysToDateStr(dateStr, -(getIsoDayOfWeek(dateStr) - 1));
}

function getTimeZoneOffsetMs(utcMs, timeZone) {
  const localStr = formatInTimeZone(utcMs, timeZone); // YYYY-MM-DDTHH:mm:ss
  const [dPart, tPart] = localStr.split('T');
  const { year, month, day } = parseDateParts(dPart);
  const [hour, minute, second] = tPart.split(':').map(Number);
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return asUtc - utcMs;
}

/**
 * Converts a local office date (YYYY-MM-DD) + time (HH:mm) in an IANA time zone
 * into a UTC timestamp (ms), with strict DST rules:
 * - Spring-forward nonexistent local time -> throws 422 NONEXISTENT_LOCAL_TIME.
 * - Fall-back ambiguous local time -> deterministically picks the FIRST (earliest UTC)
 *   occurrence and sets { ambiguous: true }.
 */
export function resolveLocalTimeToUtc(dateStr, timeStr, timeZone) {
  const { year, month, day } = parseDateParts(dateStr);
  const { hour, minute } = parseTimeParts(timeStr);
  const targetLocal = `${dateStr}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`;
  const naiveUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0);

  // Sample offsets 24h before and 24h after to capture any DST transition
  const offsetBefore = getTimeZoneOffsetMs(naiveUtcMs - 86400000, timeZone);
  const offsetAfter = getTimeZoneOffsetMs(naiveUtcMs + 86400000, timeZone);

  const uniqueOffsets = offsetBefore === offsetAfter
    ? [offsetBefore]
    : [offsetBefore, offsetAfter];

  const matches = [];
  for (const offset of uniqueOffsets) {
    const candidateMs = naiveUtcMs - offset;
    if (formatInTimeZone(candidateMs, timeZone) === targetLocal) {
      matches.push(candidateMs);
    }
  }

  // Also check offset right at naiveUtcMs in case of adjacent transitions
  if (matches.length === 0) {
    const midOffset = getTimeZoneOffsetMs(naiveUtcMs, timeZone);
    const candidateMs = naiveUtcMs - midOffset;
    if (formatInTimeZone(candidateMs, timeZone) === targetLocal) {
      matches.push(candidateMs);
    }
  }

  if (matches.length === 0) {
    throw new AppError(
      422,
      'NONEXISTENT_LOCAL_TIME',
      `Local time ${dateStr} ${timeStr} does not exist in time zone ${timeZone} due to a DST transition.`
    );
  }

  const uniqueMatches = [...new Set(matches)].sort((a, b) => a - b);
  return {
    utcMs: uniqueMatches[0], // Deterministic: earliest UTC (pre-transition) occurrence
    isoUtc: new Date(uniqueMatches[0]).toISOString(),
    localDateTime: targetLocal,
    ambiguous: uniqueMatches.length > 1,
  };
}

/**
 * Expands a DAILY or WEEKLY recurrence rule (max 12 weeks / 84 days inclusive)
 * while preserving office local wall-clock time across DST transitions.
 */
export function expandRecurrenceSeries({
  frequency,
  intervalCount = 1,
  daysOfWeek = null,
  localStartDate,
  localEndDate,
  localStartTime,
  localEndTime,
  timeZone,
}) {
  const spanDays = diffDays(localStartDate, localEndDate);
  if (spanDays < 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'localEndDate cannot be before localStartDate.');
  }
  if (spanDays > 83) {
    throw new AppError(
      422,
      'RECURRENCE_LIMIT_EXCEEDED',
      'Recurring series cannot exceed 12 weeks (84 days inclusive).'
    );
  }

  const startWeek = startOfIsoWeekDateStr(localStartDate);
  const occurrences = [];

  for (let offset = 0; offset <= spanDays; offset += 1) {
    const currentDate = addDaysToDateStr(localStartDate, offset);

    if (frequency === 'DAILY') {
      if (offset % intervalCount !== 0) continue;
    } else if (frequency === 'WEEKLY') {
      const currentWeek = startOfIsoWeekDateStr(currentDate);
      const weeksDiff = Math.round(diffDays(startWeek, currentWeek) / 7);
      if (weeksDiff % intervalCount !== 0) continue;
      if (!Array.isArray(daysOfWeek) || !daysOfWeek.includes(getIsoDayOfWeek(currentDate))) {
        continue;
      }
    }

    const start = resolveLocalTimeToUtc(currentDate, localStartTime, timeZone);
    const end = resolveLocalTimeToUtc(currentDate, localEndTime, timeZone);

    if (end.utcMs <= start.utcMs) {
      throw new AppError(
        422,
        'INVALID_LOCAL_INTERVAL',
        `Resolved end time is not after start time on ${currentDate} in ${timeZone}.`
      );
    }

    occurrences.push({
      localDate: currentDate,
      localStart: start.localDateTime,
      localEnd: end.localDateTime,
      startAt: start.isoUtc,
      endAt: end.isoUtc,
      ambiguous: start.ambiguous || end.ambiguous,
    });
  }

  if (occurrences.length === 0) {
    throw new AppError(400, 'EMPTY_SERIES', 'Recurrence rule produced zero occurrences.');
  }

  return occurrences;
}
