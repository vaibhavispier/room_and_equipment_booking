import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBookingApiError,
  validateRecurringBookingForm,
  validateSingleBookingForm,
} from './bookingValidation.js';

test('validateSingleBookingForm validates required fields and time ordering', () => {
  const bad = validateSingleBookingForm({
    resourceId: '',
    title: 'A',
    localDate: '',
    localStartTime: '11:00',
    localEndTime: '10:00',
  });
  assert.ok(bad.resourceId);
  assert.ok(bad.title);
  assert.ok(bad.localDate);
  assert.ok(bad.localEndTime);

  assert.deepEqual(
    validateSingleBookingForm({
      resourceId: 'res-1',
      title: 'Team Sync',
      localDate: '2027-01-15',
      localStartTime: '10:00',
      localEndTime: '11:00',
    }),
    {}
  );
});

test('validateRecurringBookingForm enforces 12-week limit and weekly weekdays', () => {
  const tooLong = validateRecurringBookingForm({
    resourceId: 'res-1',
    title: 'Too Long',
    frequency: 'DAILY',
    localStartDate: '2027-01-01',
    localEndDate: '2027-04-01',
    localStartTime: '09:00',
    localEndTime: '10:00',
    daysOfWeek: null,
  });
  assert.ok(tooLong.localEndDate);

  const noDays = validateRecurringBookingForm({
    resourceId: 'res-1',
    title: 'Weekly Missing Days',
    frequency: 'WEEKLY',
    localStartDate: '2027-01-04',
    localEndDate: '2027-01-18',
    localStartTime: '09:00',
    localEndTime: '10:00',
    daysOfWeek: [],
  });
  assert.ok(noDays.daysOfWeek);

  assert.deepEqual(
    validateRecurringBookingForm({
      resourceId: 'res-1',
      title: 'Weekly Valid',
      frequency: 'WEEKLY',
      localStartDate: '2027-01-04',
      localEndDate: '2027-02-01',
      localStartTime: '09:00',
      localEndTime: '10:00',
      daysOfWeek: [1, 3],
    }),
    {}
  );
});

test('formatBookingApiError maps 409 conflicts and 422 quota/DST errors clearly', () => {
  const conflictMsg = formatBookingApiError({
    status: 409,
    code: 'BOOKING_CONFLICT',
    message: 'overlap',
  });
  assert.match(conflictMsg, /409/);
  assert.match(conflictMsg, /15-minute cleanup/);

  const quotaMsg = formatBookingApiError({
    status: 422,
    code: 'QUOTA_EXCEEDED',
    message: 'Limit 10h reached',
  });
  assert.match(quotaMsg, /Weekly quota exceeded/);
});
