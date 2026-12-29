import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import NavIcon from '../../components/NavIcon.jsx';
import { APP_NAME, OFFICES } from '../../contants/appConstants.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentMeta } from '../../hooks/useDocumentMeta.js';

const FEATURES = [
  {
    icon: 'bolt',
    title: 'Zero-Conflict Engine',
    desc: 'PostgreSQL GiST exclusion guarantees only one booking wins any slot.',
  },
  {
    icon: 'clock',
    title: '15-Min Cleanup Buffer',
    desc: 'Automatic turnaround time enforced between consecutive reservations.',
  },
  {
    icon: 'globe',
    title: 'DST-Safe Recurrence',
    desc: 'Daily and weekly series preserve office local time across transitions.',
  },
  {
    icon: 'shield',
    title: 'Role-Based Approvals',
    desc: 'Restricted equipment routes to Site Managers with 24-hour expiry.',
  },
];

function getOfficeTime(date, timeZone) {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return '--:--';
  }
}

export default function LandingPage() {
  const { isAuthenticated } = useAuth();
  const [now, setNow] = useState(() => new Date());

  useDocumentMeta({
    title: 'Room & Equipment Booking System — Multi-Office Workspace Platform',
    description:
      'Reserve meeting rooms and shared equipment across Bengaluru, London, and New York with conflict prevention, 15-minute cleanup buffers, and role-based approvals.',
    robots: 'index, follow',
  });

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  return (
    <section className="landing" aria-labelledby="landing-heading">
      <div className="landing__orb landing__orb--1" aria-hidden="true" />
      <div className="landing__orb landing__orb--2" aria-hidden="true" />

      <div className="landing__content">
        <span className="hero-eyebrow anim-in">
          <NavIcon name="globe" size={14} />
          Enterprise Multi-Office Platform
        </span>

        <h1 id="landing-heading" className="landing__title anim-in stagger-1">
          {APP_NAME}
        </h1>

        <p className="landing__subtitle anim-in stagger-2">
          A secure, multi-company workspace for reserving meeting rooms and shared
          equipment across global offices — with live conflict prevention, role-based
          approvals, and full auditability.
        </p>

        <div className="landing__actions anim-in stagger-3">
          {isAuthenticated ? (
            <Link to="/dashboard" className="btn btn--primary btn--lg">
              Open Dashboard
              <NavIcon name="arrowRight" size={18} />
            </Link>
          ) : (
            <>
              <Link to="/login" className="btn btn--primary btn--lg">
                User Sign In
                <NavIcon name="arrowRight" size={18} />
              </Link>
              <Link to="/admin" className="btn btn--secondary btn--lg">
                <NavIcon name="shield" size={17} />
                Admin Portal
              </Link>
            </>
          )}
        </div>

        <div className="feature-strip">
          {FEATURES.map((feat, idx) => (
            <article
              key={feat.title}
              className={`feature-tile anim-in stagger-${idx + 1}`}
            >
              <span className="feature-tile__icon">
                <NavIcon name={feat.icon} size={18} />
              </span>
              <h2 className="feature-tile__title">{feat.title}</h2>
              <p className="feature-tile__desc">{feat.desc}</p>
            </article>
          ))}
        </div>

        <p className="section-label">Global Office Time Zones</p>
        <div className="office-grid">
          {OFFICES.map((office, idx) => (
            <article
              key={office.id}
              className={`office-card anim-in stagger-${idx + 2}`}
            >
              <div className="office-card__top">
                <h2 className="office-card__city">{office.city}</h2>
                <span className="office-card__time">
                  {getOfficeTime(now, office.timezone)}
                </span>
              </div>
              <p className="office-card__meta">
                {office.country} &middot; {office.timezone}
              </p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
