export default function BrandMark({ size = 32 }) {
  return (
    <span
      className="brand-mark"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.58)}
        height={Math.round(size * 0.58)}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect x="3" y="4" width="18" height="17" rx="3" stroke="currentColor" strokeWidth="2.2" />
        <path d="M8 2.5V6M16 2.5V6M3 9.5H21" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M8.5 14.5L11 17L15.8 12.2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
