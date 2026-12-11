export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" className="flex-none" aria-hidden>
      <circle cx="15" cy="15" r="15" fill="#ededed" />
      <path d="M8 16.5h3.2l2-5 3.4 9 2.2-5.5H22" fill="none" stroke="#111" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="24.5" cy="24.5" r="4" fill="#4BCC00" stroke="#0c0c0c" strokeWidth="2" />
    </svg>
  );
}
