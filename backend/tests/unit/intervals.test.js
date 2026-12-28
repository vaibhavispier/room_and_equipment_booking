import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAvailableIntervals,
  formatInTimeZone,
  mergeIntervals,
} from '../../src/utils/intervals.js';
import { availabilityQuerySchema } from '../../src/validations/availabilityValidations.js';

test('formatInTimeZone renders Bengaluru, London (GMT/BST), and New York (EST/EDT) accurately', () => {
  const winterMs = Date.parse('2027-01-15T10:00:00Z');
  assert.equal(formatInTimeZone(winterMs, 'Asia/Kolkata'), '2027-01-15T15:30:00');
  assert.equal(formatInTimeZone(winterMs, 'Europe/London'), '2027-01-15T10:00:00');
  assert.equal(formatInTimeZone(winterMs, 'America/New_York'), '2027-01-15T05:00:00');

  const summerMs = Date.parse('2027-07-15T10:00:00Z');
  assert.equal(formatInTimeZone(summerMs, 'Europe/London'), '2027-07-15T11:00:00');
  assert.equal(formatInTimeZone(summerMs, 'America/New_York'), '2027-07-15T06:00:00');
});

test('mergeIntervals merges overlapping and adjacent intervals', () => {
  const merged = mergeIntervals([
    { startMs: 100, endMs: 200 },
    { startMs: 200, endMs: 300 },
    { startMs: 150, endMs: 250 },
    { startMs: 400, endMs: 500 },
  ]);
  assert.deepEqual(merged, [
    { startMs: 100, endMs: 300 },
    { startMs: 400, endMs: 500 },
  ]);
});

test('computeAvailableIntervals returns exact complementary gaps', () => {
  const available = computeAvailableIntervals(0, 1000, [
    { startMs: 200, endMs: 400 },
    { startMs: 600, endMs: 1000 },
  ]);
  assert.deepEqual(available, [
    { startMs: 0, endMs: 200 },
    { startMs: 400, endMs: 600 },
  ]);
});

test('availabilityQuerySchema rejects invalid ranges and >31 day windows', () => {
  assert.equal(
    availabilityQuerySchema.safeParse({
      from: '2027-01-10T09:00:00Z',
      to: '2027-01-10T09:00:00Z',
    }).success,
    false
  );

  assert.equal(
    availabilityQuerySchema.safeParse({
      from: '2027-01-01T00:00:00Z',
      to: '2027-02-05T00:00:00Z', // 35 days > 31
    }).success,
    false
  );

  assert.equal(
    availabilityQuerySchema.safeParse({
      from: '2027-01-01T00:00:00Z',
      to: '2027-01-31T00:00:00Z', // 30 days ok
    }).success,
    true
  );
});
