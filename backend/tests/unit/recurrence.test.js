import test from 'node:test';
import assert from 'node:assert/strict';
import {
  expandRecurrenceSeries,
  resolveLocalTimeToUtc,
} from '../../src/utils/recurrence.js';

test('Bengaluru (Asia/Kolkata): no DST shift across dates', () => {
  const occ = expandRecurrenceSeries({
    frequency: 'DAILY',
    intervalCount: 1,
    localStartDate: '2027-03-27',
    localEndDate: '2027-03-29',
    localStartTime: '09:00',
    localEndTime: '10:00',
    timeZone: 'Asia/Kolkata',
  });

  assert.equal(occ.length, 3);
  assert.ok(occ.every((o) => o.startAt.endsWith('T03:30:00.000Z')));
  assert.ok(occ.every((o) => o.ambiguous === false));
});

test('London (Europe/London): preserves 09:00 local time across GMT->BST spring-forward', () => {
  // Sunday 2027-03-28 clocks spring forward at 01:00 GMT -> 02:00 BST
  const occ = expandRecurrenceSeries({
    frequency: 'DAILY',
    intervalCount: 1,
    localStartDate: '2027-03-27',
    localEndDate: '2027-03-29',
    localStartTime: '09:00',
    localEndTime: '10:00',
    timeZone: 'Europe/London',
  });

  assert.equal(occ.length, 3);
  assert.equal(occ[0].startAt, '2027-03-27T09:00:00.000Z'); // GMT (UTC+0)
  assert.equal(occ[1].startAt, '2027-03-28T08:00:00.000Z'); // BST (UTC+1)
  assert.equal(occ[2].startAt, '2027-03-29T08:00:00.000Z'); // BST (UTC+1)
});

test('London (Europe/London): rejects nonexistent spring-forward time (01:30 on 2027-03-28)', () => {
  assert.throws(
    () => resolveLocalTimeToUtc('2027-03-28', '01:30', 'Europe/London'),
    (err) => err.statusCode === 422 && err.code === 'NONEXISTENT_LOCAL_TIME'
  );
});

test('London (Europe/London): fall-back ambiguous time picks earliest UTC deterministically', () => {
  // Sunday 2027-10-31 clocks fall back at 02:00 BST -> 01:00 GMT (01:30 occurs twice)
  const resolved = resolveLocalTimeToUtc('2027-10-31', '01:30', 'Europe/London');
  assert.equal(resolved.ambiguous, true);
  assert.equal(resolved.isoUtc, '2027-10-31T00:30:00.000Z'); // BST (earlier UTC)
});

test('New York (America/New_York): preserves 09:00 local time across EDT->EST fall-back and rejects skipped spring-forward time', () => {
  // Fall-back on Sunday 2027-11-07 (EDT UTC-4 -> EST UTC-5)
  const occ = expandRecurrenceSeries({
    frequency: 'DAILY',
    intervalCount: 1,
    localStartDate: '2027-11-06',
    localEndDate: '2027-11-08',
    localStartTime: '09:00',
    localEndTime: '10:00',
    timeZone: 'America/New_York',
  });

  assert.equal(occ.length, 3);
  assert.equal(occ[0].startAt, '2027-11-06T13:00:00.000Z'); // EDT (UTC-4)
  assert.equal(occ[1].startAt, '2027-11-07T14:00:00.000Z'); // EST (UTC-5)
  assert.equal(occ[2].startAt, '2027-11-08T14:00:00.000Z'); // EST (UTC-5)

  // Spring-forward skipped hour on Sunday 2027-03-14 (02:30 does not exist)
  assert.throws(
    () => resolveLocalTimeToUtc('2027-03-14', '02:30', 'America/New_York'),
    (err) => err.statusCode === 422 && err.code === 'NONEXISTENT_LOCAL_TIME'
  );

  // Fall-back ambiguous time 01:30 occurs twice; picks EDT (earliest UTC = 05:30Z)
  const ambiguous = resolveLocalTimeToUtc('2027-11-07', '01:30', 'America/New_York');
  assert.equal(ambiguous.ambiguous, true);
  assert.equal(ambiguous.isoUtc, '2027-11-07T05:30:00.000Z');
});

test('expandRecurrenceSeries rejects horizon exceeding 12 weeks (84 days inclusive)', () => {
  assert.throws(
    () =>
      expandRecurrenceSeries({
        frequency: 'WEEKLY',
        intervalCount: 1,
        daysOfWeek: [1],
        localStartDate: '2027-01-04',
        localEndDate: '2027-03-29', // 84 days after start (> 83)
        localStartTime: '09:00',
        localEndTime: '10:00',
        timeZone: 'Asia/Kolkata',
      }),
    (err) => err.statusCode === 422 && err.code === 'RECURRENCE_LIMIT_EXCEEDED'
  );
});
