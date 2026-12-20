const KOLKATA_OFFSET_MS = 330 * 60 * 1000;

/** Format an instant for a campus-local datetime-local field. */
export function campusLocalInput(date: Date): string {
  return new Date(date.getTime() + KOLKATA_OFFSET_MS).toISOString().slice(0, 16);
}

/** Campus schedules use Asia/Kolkata, independently of the browser timezone. */
export function campusInputToIso(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Enter a valid campus date and time.');
  const date = new Date(value + '+05:30');
  if (!Number.isFinite(date.getTime()) || campusLocalInput(date) !== value) throw new Error('Enter a valid campus date and time.');
  return date.toISOString();
}

export function campusTimeWindow(start: string, end: string) {
  const effectiveStart = campusInputToIso(start);
  const effectiveEnd = campusInputToIso(end);
  if (effectiveEnd <= effectiveStart) throw new Error('End time must be after the start time.');
  return { effectiveStart, effectiveEnd };
}

export function formatCampusTime(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : 'Time unavailable';
}
