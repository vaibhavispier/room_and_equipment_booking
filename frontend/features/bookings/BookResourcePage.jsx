import { useEffect, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import AvailabilityCalendar from '../../components/AvailabilityCalendar.jsx';
import BookingForm from '../../components/BookingForm.jsx';
import SectionCard from '../../components/SectionCard.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useAvailability } from '../../hooks/useAvailability.js';
import { useTenant } from '../../hooks/useTenant.js';
import {
  createBooking,
  createBookingSeries,
  listMyBookings,
} from '../../services/bookingService.js';
import { listResources } from '../../services/resourceService.js';

const WEEKLY_LIMIT_HOURS = 10;

export default function BookResourcePage() {
  const { selectedOffice } = useOutletContext() || {};
  const [searchParams] = useSearchParams();
  const { accessToken } = useAuth();
  const { activeTenant } = useTenant();

  const [resources, setResources] = useState([]);
  const [selectedResourceId, setSelectedResourceId] = useState(
    searchParams.get('resourceId') || ''
  );
  const [myBookings, setMyBookings] = useState([]);

  const officeTimezone = selectedOffice?.timezone || 'Asia/Kolkata';

  // Default 7-day availability window starting now
  const [windowStart] = useState(() => new Date().toISOString());
  const [windowEnd] = useState(
    () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
  );

  useEffect(() => {
    if (!accessToken || !activeTenant?.tenantId) return;
    const controller = new AbortController();

    Promise.all([
      listResources({ accessToken, tenantId: activeTenant.tenantId, signal: controller.signal }).catch(() => []),
      listMyBookings({ accessToken, tenantId: activeTenant.tenantId, signal: controller.signal }).catch(() => []),
    ]).then(([resRows, bkRows]) => {
      if (controller.signal.aborted) return;
      setResources(resRows.filter((r) => r.isActive));
      setMyBookings(bkRows);
    });

    return () => controller.abort();
  }, [accessToken, activeTenant?.tenantId]);

  const {
    availability,
    loading: availLoading,
    error: availError,
    refresh: refreshAvailability,
  } = useAvailability({
    accessToken,
    tenantId: activeTenant?.tenantId,
    resourceId: selectedResourceId,
    from: windowStart,
    to: windowEnd,
  });

  const usedHours = Math.round(
    myBookings
      .filter((b) => ['CONFIRMED', 'PENDING_APPROVAL'].includes(b.status))
      .reduce((sum, b) => sum + Math.max(0, (Date.parse(b.endAt) - Date.parse(b.startAt)) / 3600000), 0) * 10
  ) / 10;

  async function handleSubmitSingle(payload) {
    const result = await createBooking({
      accessToken,
      tenantId: activeTenant?.tenantId,
      payload,
    });
    refreshAvailability();
    return result;
  }

  async function handleSubmitRecurring(payload) {
    const result = await createBookingSeries({
      accessToken,
      tenantId: activeTenant?.tenantId,
      payload,
    });
    refreshAvailability();
    return result;
  }

  return (
    <div className="dash-page">
      <div className="dash-page__header">
        <div>
          <h1 className="dash-page__title">Book a Resource</h1>
          <p className="dash-page__subtitle">
            {officeTimezone} · Weekly quota: {usedHours}h / {WEEKLY_LIMIT_HOURS}h used (cleanup excluded)
          </p>
        </div>
      </div>

      <div className="dash-grid">
        <SectionCard
          title="Reservation Form"
          subtitle="One-time or daily/weekly recurring (up to 12 weeks)"
        >
          <BookingForm
            resources={resources}
            selectedResourceId={selectedResourceId}
            onSelectResource={setSelectedResourceId}
            officeTimezone={officeTimezone}
            onSubmitSingle={handleSubmitSingle}
            onSubmitRecurring={handleSubmitRecurring}
            onConflict={refreshAvailability}
          />
        </SectionCard>

        <SectionCard
          title="Availability Calendar"
          subtitle="Authoritative server intervals (incl. 15-min cleanup & pending approvals)"
        >
          <AvailabilityCalendar
            availability={availability}
            loading={availLoading}
            error={availError}
            onRefresh={refreshAvailability}
          />
        </SectionCard>
      </div>
    </div>
  );
}
