const indiaDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});
const indiaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

type Input = string | null | undefined;

// Offset-bearing timestamps are instants. Legacy dates and clocks without a zone
// are already Indian local values and must not depend on the viewer's device.
export function visitInstant(value: Input): number {
  const raw = value?.trim();
  if (!raw) return NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return Date.parse(raw + 'T00:00:00+05:30');
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(raw)) return NaN;
  const iso = raw.replace(' ', 'T');
  return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : iso + '+05:30');
}

export function visitParts(actual: Input, legacyDate?: Input, legacyTime?: Input) {
  const raw = actual?.trim() || legacyTime?.trim();
  const date = legacyDate?.trim();
  const clock = raw?.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?$/);
  if (clock) {
    const time = clock[1].padStart(2, '0') + ':' + clock[2] + ':' + (clock[3] ?? '00');
    return { date: date?.slice(0, 10), time };
  }
  const instant = visitInstant(raw || (date?.includes('T') ? date : null));
  if (!Number.isFinite(instant)) return { date: undefined, time: undefined };
  return { date: indiaDate.format(instant), time: indiaClock.format(instant) };
}

export function formatVisitTime(value: Input) {
  const { time } = visitParts(value);
  if (!time) return '—';
  const hour = Number(time.slice(0, 2));
  return (hour % 12 || 12) + ':' + time.slice(3, 5) + (hour < 12 ? ' AM' : ' PM');
}

// Calendar controls operate on local date fields. Seed them with India's day,
// then keep the selected calendar date intact when constructing API filters.
export function indiaCalendarToday(now = new Date()) {
  return new Date(indiaDate.format(now) + 'T00:00:00');
}

export function indiaDayKey(value: Input) {
  if (!value) return '';
  if (value.length === 10) return value;
  const instant = visitInstant(value);
  return Number.isFinite(instant) ? indiaDate.format(instant) : value.slice(0, 10);
}
