export function formatInTimeZone(ms, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(ms)).map((p) => [p.type, p.value])
  );
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}:${parts.second}`;
}

/**
 * Merges overlapping or adjacent [startMs, endMs) intervals.
 */
export function mergeIntervals(intervals) {
  if (!Array.isArray(intervals) || intervals.length === 0) {
    return [];
  }

  const sorted = intervals
    .filter((item) => item.endMs > item.startMs)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  const merged = [];
  for (const current of sorted) {
    const last = merged[merged.length - 1];
    if (!last || current.startMs > last.endMs) {
      merged.push({ startMs: current.startMs, endMs: current.endMs });
    } else if (current.endMs > last.endMs) {
      last.endMs = current.endMs;
    }
  }

  return merged;
}

/**
 * Returns complementary available intervals within [windowStartMs, windowEndMs).
 */
export function computeAvailableIntervals(windowStartMs, windowEndMs, occupiedIntervals) {
  if (windowEndMs <= windowStartMs) {
    return [];
  }

  const clamped = occupiedIntervals
    .map((item) => ({
      startMs: Math.max(windowStartMs, item.startMs),
      endMs: Math.min(windowEndMs, item.endMs),
    }))
    .filter((item) => item.endMs > item.startMs);

  const merged = mergeIntervals(clamped);
  const available = [];
  let cursor = windowStartMs;

  for (const block of merged) {
    if (block.startMs > cursor) {
      available.push({ startMs: cursor, endMs: block.startMs });
    }
    if (block.endMs > cursor) {
      cursor = block.endMs;
    }
  }

  if (cursor < windowEndMs) {
    available.push({ startMs: cursor, endMs: windowEndMs });
  }

  return available;
}
