export default function SectionCard({ title, subtitle = '', action = null, children }) {
  return (
    <section className="section-card">
      <header className="section-card__header">
        <div>
          <h2 className="section-card__title">{title}</h2>
          {subtitle && <p className="section-card__subtitle">{subtitle}</p>}
        </div>
        {action && <div className="section-card__action">{action}</div>}
      </header>
      <div className="section-card__body">{children}</div>
    </section>
  );
}
