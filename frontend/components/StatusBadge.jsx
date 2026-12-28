const STATUS_STYLES = {
  CONFIRMED: { label: 'Confirmed', className: 'status-badge--success' },
  APPROVED: { label: 'Approved', className: 'status-badge--success' },
  PENDING_APPROVAL: { label: 'Pending Approval', className: 'status-badge--warning' },
  PENDING: { label: 'Pending', className: 'status-badge--warning' },
  REJECTED: { label: 'Rejected', className: 'status-badge--danger' },
  CANCELLED: { label: 'Cancelled', className: 'status-badge--muted' },
  EXPIRED: { label: 'Expired', className: 'status-badge--muted' },
};

export default function StatusBadge({ status }) {
  const meta = STATUS_STYLES[status] || {
    label: status || 'Unknown',
    className: 'status-badge--muted',
  };

  return <span className={`status-badge ${meta.className}`}>{meta.label}</span>;
}
