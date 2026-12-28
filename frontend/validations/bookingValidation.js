export function validateSingleBookingForm({
  resourceId,
  title,
  localDate,
  localStartTime,
  localEndTime,
}) {
  const errors = {};
  if (!resourceId) errors.resourceId = 'Please select a resource.';
  if (!(title || '').trim() || title.trim().length < 2) {
    errors.title = 'Title must be at least 2 characters.';
  }
  if (!localDate) errors.localDate = 'Date is required.';
  if (!localStartTime) errors.localStartTime = 'Start time is required.';
  if (!localEndTime) errors.localEndTime = 'End time is required.';
  if (localStartTime && localEndTime && localEndTime <= localStartTime) {
    errors.localEndTime = 'End time must be after start time.';
  }
  return errors;
}

export function validateRecurringBookingForm({
  resourceId,
  title,
  frequency,
  localStartDate,
  localEndDate,
  localStartTime,
  localEndTime,
  daysOfWeek,
}) {
  const errors = {};
  if (!resourceId) errors.resourceId = 'Please select a resource.';
  if (!(title || '').trim() || title.trim().length < 2) {
    errors.title = 'Title must be at least 2 characters.';
  }
  if (!localStartDate) errors.localStartDate = 'Start date is required.';
  if (!localEndDate) errors.localEndDate = 'End date is required.';
  if (localStartDate && localEndDate) {
    const startMs = Date.parse(`${localStartDate}T00:00:00Z`);
    const endMs = Date.parse(`${localEndDate}T00:00:00Z`);
    const diffDays = Math.round((endMs - startMs) / 86400000);
    if (diffDays < 0) {
      errors.localEndDate = 'End date must be on or after start date.';
    } else if (diffDays > 83) {
      errors.localEndDate = 'Recurring bookings cannot exceed 12 weeks (84 days inclusive).';
    }
  }
  if (!localStartTime) errors.localStartTime = 'Start time is required.';
  if (!localEndTime) errors.localEndTime = 'End time is required.';
  if (localStartTime && localEndTime && localEndTime <= localStartTime) {
    errors.localEndTime = 'End time must be after start time.';
  }
  if (frequency === 'WEEKLY' && (!Array.isArray(daysOfWeek) || daysOfWeek.length === 0)) {
    errors.daysOfWeek = 'Select at least one weekday for weekly recurrence.';
  }
  return errors;
}

/**
 * Formats a booking conflict or API error into a clear, actionable message.
 */
export function formatBookingApiError(err) {
  if (!err) return 'Unable to complete booking request.';
  if (err.status === 409) {
    if (err.code === 'BOOKING_CONFLICT') {
      return 'Slot conflict (409): This time overlaps an existing booking or its 15-minute cleanup interval. Refresh availability and pick another slot.';
    }
    if (err.code === 'APPROVAL_EXPIRED') {
      return 'Conflict (409): This approval expired after 24 hours and the resource has been released.';
    }
    return `Conflict (409): ${err.message}`;
  }
  if (err.status === 422 && err.code === 'QUOTA_EXCEEDED') {
    return `Weekly quota exceeded: ${err.message}`;
  }
  if (err.status === 422 && err.code === 'NONEXISTENT_LOCAL_TIME') {
    return `DST transition error: ${err.message}`;
  }
  return err.message || 'Unable to complete booking request.';
}
