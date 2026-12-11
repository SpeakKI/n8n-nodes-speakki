const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;
const LOCAL_DATE_TIME =
	/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?)?$/;

/** Offset of `timeZone` at the instant `utcMs`, in milliseconds (east of UTC is positive). */
function zoneOffsetMs(utcMs: number, timeZone: string): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	}).formatToParts(new Date(utcMs));
	const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
	const asUtc = Date.UTC(
		get('year'),
		get('month') - 1,
		get('day'),
		get('hour'),
		get('minute'),
		get('second'),
	);
	return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * SpeakKI needs ISO 8601 with an offset. n8n date fields often come without
 * one; such values are wall-clock times in the workflow's time zone, not in
 * the time zone of the n8n process.
 *
 * Returns undefined for empty input and throws for values that are not a date.
 */
export function toIsoDateTime(value: unknown, timeZone: string): string | undefined {
	if (value === undefined || value === null) return undefined;
	if (typeof value !== 'string') throw new Error(`Invalid date: ${String(value)}`);
	const trimmed = value.trim();
	if (trimmed === '') return undefined;

	if (HAS_OFFSET.test(trimmed)) {
		if (Number.isNaN(new Date(trimmed).getTime())) throw new Error(`Invalid date: ${trimmed}`);
		return trimmed;
	}

	const match = LOCAL_DATE_TIME.exec(trimmed);
	if (!match) throw new Error(`Invalid date: ${trimmed}`);
	const [, year, month, day, hour = '0', minute = '0', second = '0', fraction = '0'] = match;
	const wallClock = Date.UTC(
		Number(year),
		Number(month) - 1,
		Number(day),
		Number(hour),
		Number(minute),
		Number(second),
		Number(fraction.padEnd(3, '0')),
	);
	if (Number.isNaN(wallClock)) throw new Error(`Invalid date: ${trimmed}`);

	// Two passes: the offset at the guessed instant can differ from the offset
	// at the real one right around a daylight-saving change.
	let utc = wallClock - zoneOffsetMs(wallClock, timeZone);
	utc = wallClock - zoneOffsetMs(utc, timeZone);
	return new Date(utc).toISOString();
}
