import EmptyState from '../../components/EmptyState.jsx';
import SectionCard from '../../components/SectionCard.jsx';

export default function PlaceholderSectionPage({ title, description }) {
  return (
    <div className="dash-page">
      <div className="dash-page__header">
        <div>
          <h1 className="dash-page__title">{title}</h1>
          <p className="dash-page__subtitle">{description}</p>
        </div>
      </div>

      <SectionCard title={title}>
        <EmptyState
          title="Module ready for next milestone"
          description="Navigation and layout are wired. Interactive views will be added in an upcoming milestone."
        />
      </SectionCard>
    </div>
  );
}
