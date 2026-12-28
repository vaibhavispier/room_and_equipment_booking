import NavIcon from './NavIcon.jsx';

export default function StatCard({
  label,
  value,
  hint = '',
  tone = 'default',
  icon = null,
}) {
  return (
    <article className={`stat-card stat-card--${tone}`}>
      <div className="stat-card__top">
        <p className="stat-card__label">{label}</p>
        {icon && (
          <span className="stat-card__icon">
            <NavIcon name={icon} size={17} />
          </span>
        )}
      </div>
      <p className="stat-card__value">{value}</p>
      {hint && <p className="stat-card__hint">{hint}</p>}
    </article>
  );
}
