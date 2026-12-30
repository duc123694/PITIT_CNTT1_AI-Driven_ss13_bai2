import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysISO,
  formatDateVN,
  generateWeeklyDates,
  getCurrentLocalDateTime,
  isBookingNotStarted,
  isValidTimeRange,
} from '../src/date.js';

describe('date helpers', () => {
  it('formatDateVN converts YYYY-MM-DD to DD/MM/YYYY', () => {
    assert.equal(formatDateVN('2026-12-14'), '14/12/2026');
    assert.equal(formatDateVN('2026-01-05'), '05/01/2026');
  });

  it('formatDateVN handles empty or non-ISO values gracefully', () => {
    assert.equal(formatDateVN(''), '');
    assert.equal(formatDateVN(null), '');
    assert.equal(formatDateVN('14/12/2026'), '14/12/2026');
  });

  it('addDaysISO adds days across month and year boundaries', () => {
    assert.equal(addDaysISO('2026-12-28', 7), '2027-01-04');
    assert.equal(addDaysISO('2026-02-25', 7), '2026-03-04');
  });

  it('generateWeeklyDates returns weekly ISO dates for the given week count', () => {
    assert.deepEqual(generateWeeklyDates('2026-12-16', 3), [
      '2026-12-16',
      '2026-12-23',
      '2026-12-30',
    ]);
  });

  it('isBookingNotStarted checks future date and same-day start time', () => {
    const now = {date: '2026-12-11', time: '09:30'};
    assert.equal(isBookingNotStarted({date: '2026-12-12', startTime: '08:00'}, now), true);
    assert.equal(isBookingNotStarted({date: '2026-12-11', startTime: '09:31'}, now), true);
    assert.equal(isBookingNotStarted({date: '2026-12-11', startTime: '09:30'}, now), false);
    assert.equal(isBookingNotStarted({date: '2026-12-11', startTime: '09:00'}, now), false);
    assert.equal(isBookingNotStarted({date: '2026-12-10', startTime: '18:00'}, now), false);
  });

  it('isValidTimeRange validates HH:MM format and endTime > startTime', () => {
    assert.equal(isValidTimeRange('09:00', '10:00'), true);
    assert.equal(isValidTimeRange('10:00', '10:00'), false);
    assert.equal(isValidTimeRange('11:00', '10:00'), false);
    assert.equal(isValidTimeRange('9:00', '10:00'), false);
    assert.equal(isValidTimeRange('25:00', '26:00'), false);
    assert.equal(isValidTimeRange('', '10:00'), false);
    assert.equal(isValidTimeRange('09:00', null), false);
  });

  it('getCurrentLocalDateTime always resolves Vietnam time (UTC+7) regardless of process TZ', () => {
    const prevTZ = process.env.TZ;
    try {
      // Incident timestamp: Fri Dec 11 2026 03:30:00 GMT+0000 === 10:30 Vietnam time
      const incidentInstant = new Date('2026-12-11T03:30:00.000Z');
      // Cross-midnight / cross-year instant: 2026-12-31 17:30 UTC === 2027-01-01 00:30 Vietnam time
      const midnightInstant = new Date('2026-12-31T17:30:00.000Z');

      for (const tz of ['UTC', 'America/New_York', 'Asia/Ho_Chi_Minh', 'Pacific/Kiritimati']) {
        process.env.TZ = tz;
        assert.deepEqual(getCurrentLocalDateTime(incidentInstant), {
          date: '2026-12-11',
          time: '10:30',
        });
        assert.equal(
          isBookingNotStarted({date: '2026-12-11', startTime: '09:00'}, getCurrentLocalDateTime(incidentInstant)),
          false,
        );

        assert.deepEqual(getCurrentLocalDateTime(midnightInstant), {
          date: '2027-01-01',
          time: '00:30',
        });
      }
    } finally {
      if (prevTZ === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = prevTZ;
      }
    }
  });
});
