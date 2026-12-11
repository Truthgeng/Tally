// Faint flowing lines behind the hero, like the Pulse reference, in a dark key.
export function Lines() {
  const paths = Array.from({ length: 9 }, (_, i) => {
    const y = 60 + i * 70;
    return `M-50 ${y} C 300 ${y - 120 + i * 9}, 700 ${y + 140 - i * 11}, 1500 ${y - 40}`;
  });
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1440 760" preserveAspectRatio="none" aria-hidden>
      {paths.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={i % 3 === 0 ? "rgba(75,204,0,0.10)" : "rgba(255,255,255,0.05)"} strokeWidth="1" />
      ))}
    </svg>
  );
}
