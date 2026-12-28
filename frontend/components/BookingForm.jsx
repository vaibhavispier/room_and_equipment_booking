import { useState } from 'react';
import {
  formatBookingApiError,
  validateRecurringBookingForm,
  validateSingleBookingForm,
} from '../validations/bookingValidation.js';

const WEEKDAYS = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 7, label: 'Sun' },
];

const OFFICE_OFFSETS = {
  'Asia/Kolkata': '+05:30',
  'Europe/London': 'Z',
  'America/New_York': 'Z',
};

function buildIsoInput(localDate, localTime, timeZone) {
  // Uses explicit offset for non-DST Asia/Kolkata; server always remains authoritative for DST
  const suffix = OFFICE_OFFSETS[timeZone] || 'Z';
  return `${localDate}T${localTime}:00${suffix}`;
}

export default function BookingForm({
  resources,
  selectedResourceId,
  onSelectResource,
  officeTimezone,
  onSubmitSingle,
  onSubmitRecurring,
  onConflict,
}) {
  const [mode, setMode] = useState('SINGLE'); // SINGLE | DAILY | WEEKLY
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [localDate, setLocalDate] = useState('2027-01-12');
  const [localEndDate, setLocalEndDate] = useState('2027-01-26');
  const [localStartTime, setLocalStartTime] = useState('10:00');
  const [localEndTime, setLocalEndTime] = useState('11:00');
  const [intervalCount, setIntervalCount] = useState(1);
  const [daysOfWeek, setDaysOfWeek] = useState([1, 3]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectedResource = resources.find((r) => r.id === selectedResourceId) || null;

  function toggleWeekday(day) {
    setDaysOfWeek((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');
    setSuccessMsg('');

    if (mode === 'SINGLE') {
      const errors = validateSingleBookingForm({
        resourceId: selectedResourceId,
        title,
        localDate,
        localStartTime,
        localEndTime,
      });
      setFieldErrors(errors);
      if (Object.keys(errors).length > 0) return;

      setSubmitting(true);
      try {
        const result = await onSubmitSingle({
          resourceId: selectedResourceId,
          title: title.trim(),
          notes: notes.trim() || null,
          startAt: buildIsoInput(localDate, localStartTime, officeTimezone),
          endAt: buildIsoInput(localDate, localEndTime, officeTimezone),
        });
        const msg =
          result?.status === 'PENDING_APPROVAL'
            ? 'Booking submitted and awaiting Site Manager approval (expires in 24 hours).'
            : 'Booking confirmed! A 15-minute cleanup buffer has been added automatically.';
        setSuccessMsg(msg);
        setTitle('');
        setNotes('');
      } catch (err) {
        setFormError(formatBookingApiError(err));
        if (err?.status === 409 && onConflict) {
          onConflict(err);
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // DAILY or WEEKLY recurring series
    const errors = validateRecurringBookingForm({
      resourceId: selectedResourceId,
      title,
      frequency: mode,
      localStartDate: localDate,
      localEndDate,
      localStartTime,
      localEndTime,
      daysOfWeek: mode === 'WEEKLY' ? daysOfWeek : null,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const result = await onSubmitRecurring({
        resourceId: selectedResourceId,
        title: title.trim(),
        notes: notes.trim() || null,
        frequency: mode,
        intervalCount: Number(intervalCount) || 1,
        daysOfWeek: mode === 'WEEKLY' ? daysOfWeek : null,
        localStartDate: localDate,
        localEndDate,
        localStartTime,
        localEndTime,
      });
      setSuccessMsg(
        `Recurring series created (${result?.occurrenceCount || 0} occurrences in ${result?.timezone || officeTimezone}).`
      );
      setTitle('');
      setNotes('');
    } catch (err) {
      setFormError(formatBookingApiError(err));
      if (err?.status === 409 && onConflict) {
        onConflict(err);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="auth-form" noValidate>
      {formError && (
        <div className="alert alert--error" role="alert">
          {formError}
        </div>
      )}
      {successMsg && (
        <div className="alert alert--success" role="status">
          {successMsg}
        </div>
      )}

      <div className="form-field">
        <label htmlFor="bk-resource">Resource</label>
        <select
          id="bk-resource"
          value={selectedResourceId}
          onChange={(e) => onSelectResource(e.target.value)}
        >
          <option value="">Select a room or equipment...</option>
          {resources.map((res) => (
            <option key={res.id} value={res.id}>
              {res.name} ({res.type}{res.isRestricted ? ' · Approval Required' : ''})
            </option>
          ))}
        </select>
        {fieldErrors.resourceId && <span className="field-error">{fieldErrors.resourceId}</span>}
      </div>

      {selectedResource?.isRestricted && (
        <div className="alert alert--warning" role="status">
          This resource requires <strong>Site Manager approval</strong>. Pending requests block the slot and expire after 24 hours.
        </div>
      )}

      <fieldset className="mode-fieldset">
        <legend>Booking Type</legend>
        <div className="mode-options">
          {['SINGLE', 'DAILY', 'WEEKLY'].map((opt) => (
            <label key={opt} className="mode-chip">
              <input
                type="radio"
                name="bookingMode"
                value={opt}
                checked={mode === opt}
                onChange={() => setMode(opt)}
              />
              <span>{opt === 'SINGLE' ? 'One-time' : opt === 'DAILY' ? 'Daily' : 'Weekly'}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="form-field">
        <label htmlFor="bk-title">Title</label>
        <input
          id="bk-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Architecture Review"
          required
        />
        {fieldErrors.title && <span className="field-error">{fieldErrors.title}</span>}
      </div>

      <div className="form-row">
        <div className="form-field">
          <label htmlFor="bk-date">{mode === 'SINGLE' ? 'Date' : 'Start Date'}</label>
          <input
            id="bk-date"
            type="date"
            value={localDate}
            onChange={(e) => setLocalDate(e.target.value)}
            required
          />
          {fieldErrors.localDate && <span className="field-error">{fieldErrors.localDate}</span>}
          {fieldErrors.localStartDate && (
            <span className="field-error">{fieldErrors.localStartDate}</span>
          )}
        </div>

        {mode !== 'SINGLE' && (
          <div className="form-field">
            <label htmlFor="bk-end-date">End Date (max 12 weeks)</label>
            <input
              id="bk-end-date"
              type="date"
              value={localEndDate}
              onChange={(e) => setLocalEndDate(e.target.value)}
              required
            />
            {fieldErrors.localEndDate && (
              <span className="field-error">{fieldErrors.localEndDate}</span>
            )}
          </div>
        )}
      </div>

      <div className="form-row">
        <div className="form-field">
          <label htmlFor="bk-start-time">Start Time ({officeTimezone})</label>
          <input
            id="bk-start-time"
            type="time"
            value={localStartTime}
            onChange={(e) => setLocalStartTime(e.target.value)}
            required
          />
          {fieldErrors.localStartTime && (
            <span className="field-error">{fieldErrors.localStartTime}</span>
          )}
        </div>
        <div className="form-field">
          <label htmlFor="bk-end-time">End Time ({officeTimezone})</label>
          <input
            id="bk-end-time"
            type="time"
            value={localEndTime}
            onChange={(e) => setLocalEndTime(e.target.value)}
            required
          />
          {fieldErrors.localEndTime && (
            <span className="field-error">{fieldErrors.localEndTime}</span>
          )}
        </div>
      </div>

      {mode !== 'SINGLE' && (
        <div className="form-field">
          <label htmlFor="bk-interval">Repeat every</label>
          <input
            id="bk-interval"
            type="number"
            min={1}
            max={12}
            value={intervalCount}
            onChange={(e) => setIntervalCount(e.target.value)}
          />
        </div>
      )}

      {mode === 'WEEKLY' && (
        <fieldset className="mode-fieldset">
          <legend>Weekdays</legend>
          <div className="mode-options">
            {WEEKDAYS.map((day) => (
              <label key={day.value} className="mode-chip">
                <input
                  type="checkbox"
                  checked={daysOfWeek.includes(day.value)}
                  onChange={() => toggleWeekday(day.value)}
                />
                <span>{day.label}</span>
              </label>
            ))}
          </div>
          {fieldErrors.daysOfWeek && <span className="field-error">{fieldErrors.daysOfWeek}</span>}
        </fieldset>
      )}

      <div className="form-field">
        <label htmlFor="bk-notes">Notes (optional)</label>
        <input
          id="bk-notes"
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Setup notes"
        />
      </div>

      <button type="submit" className="btn btn--primary" disabled={submitting}>
        {submitting
          ? 'Submitting...'
          : mode === 'SINGLE'
            ? 'Confirm Booking'
            : 'Create Recurring Series'}
      </button>
    </form>
  );
}
