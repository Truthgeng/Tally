// Follows Coingecko's attribution guide: text plus the official logo, linked.
export function Attribution({ compact = false }: { compact?: boolean }) {
  return (
    <a
      href="https://www.coingecko.com/en/api"
      target="_blank"
      rel="noreferrer"
      className="inline-flex flex-none items-center gap-2 whitespace-nowrap text-sm text-mute hover:text-white"
    >
      <span>{compact ? "Data powered by" : "Market and on-chain data powered by"}</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="https://framerusercontent.com/images/ZEEKZ6Q7KpIrkIzeeREeoZ5sXss.svg"
        alt="Coingecko"
        className="h-5 w-auto rounded bg-white px-1.5 py-0.5"
      />
      <span className="sr-only">Coingecko API</span>
    </a>
  );
}
