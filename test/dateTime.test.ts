import { describe, expect, it } from 'vitest';

import { toIsoDateTime } from '../nodes/shared/dateTime';

describe('toIsoDateTime', () => {
	it('reads values without offset in the workflow time zone', () => {
		expect(toIsoDateTime('2026-12-10T07:00:00', 'Europe/Berlin')).toBe('2026-12-10T06:00:00.000Z');
		expect(toIsoDateTime('2026-07-10T07:00:00', 'Europe/Berlin')).toBe('2026-07-10T05:00:00.000Z');
		expect(toIsoDateTime('2026-12-10 07:00', 'America/New_York')).toBe('2026-12-10T12:00:00.000Z');
		expect(toIsoDateTime('2026-12-10T07:00:00.5', 'UTC')).toBe('2026-12-10T07:00:00.500Z');
	});

	it('treats a date without time as midnight in the workflow time zone', () => {
		expect(toIsoDateTime('2026-11-01', 'Europe/Berlin')).toBe('2026-10-31T23:00:00.000Z');
	});

	it('handles the hours around daylight-saving changes', () => {
		// 25.10.2026 03:00 CEST -> 02:00 CET; 03:30 is CET afterwards.
		expect(toIsoDateTime('2026-10-25T03:30:00', 'Europe/Berlin')).toBe('2026-10-25T02:30:00.000Z');
		expect(toIsoDateTime('2026-10-25T01:30:00', 'Europe/Berlin')).toBe('2026-10-24T23:30:00.000Z');
		// 29.03.2026 02:00 CET -> 03:00 CEST; 04:00 is CEST.
		expect(toIsoDateTime('2026-03-29T04:00:00', 'Europe/Berlin')).toBe('2026-03-29T02:00:00.000Z');
	});

	it('keeps values that already carry an offset', () => {
		expect(toIsoDateTime('2026-12-10T07:00:00Z', 'Europe/Berlin')).toBe('2026-12-10T07:00:00Z');
		expect(toIsoDateTime(' 2026-12-10T07:00:00+01:00 ', 'UTC')).toBe('2026-12-10T07:00:00+01:00');
	});

	it('returns undefined for empty input', () => {
		expect(toIsoDateTime('', 'UTC')).toBeUndefined();
		expect(toIsoDateTime('  ', 'UTC')).toBeUndefined();
		expect(toIsoDateTime(undefined, 'UTC')).toBeUndefined();
	});

	it('rejects values that are not a date', () => {
		expect(() => toIsoDateTime('gestern', 'UTC')).toThrow('Invalid date');
		expect(() => toIsoDateTime('10.12.2026', 'UTC')).toThrow('Invalid date');
		expect(() => toIsoDateTime('garbageZ', 'UTC')).toThrow('Invalid date');
	});
});
