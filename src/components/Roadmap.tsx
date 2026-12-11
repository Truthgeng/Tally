// "What comes next": planned upgrades. Copy says plainly these are not built yet.
const NEXT: { when: string; h: string; p: string }[] = [
  {
    when: "Next",
    h: "Alerts in Telegram and X",
    p: "The daily watch already spots unlocks, burns and drift. Next it messages the founder where they already are, with the draft fix attached.",
  },
  {
    when: "Next",
    h: "Unlock calendar",
    p: "Read the schedules inside Streamflow and Jupiter Lock contracts, so Tally warns you before tokens unlock and your market cap jumps.",
  },
  {
    when: "Next",
    h: "Listed-the-moment alert",
    p: "Use Coingecko's listing webhook to tell the founder the minute their token goes live, then switch straight into watch mode.",
  },
  {
    when: "Later",
    h: "Every chain Coingecko tracks",
    p: "The same agent for Base, BNB Chain and Ethereum tokens. Coingecko's on-chain data already covers 360+ networks.",
  },
  {
    when: "Later",
    h: "Team wallets found by money trail",
    p: "Follow who funded each big wallet from the deployer, so hidden team wallets are flagged even when they look like normal holders.",
  },
  {
    when: "Later",
    h: "Signed supply history on Solana",
    p: "Write each day's supply snapshot on-chain, signed by the founder, so anyone can check the numbers were never edited.",
  },
  {
    when: "Later",
    h: "For launchpads",
    p: "Launchpads like Bags and pump.fun could offer Tally to every creator whose token graduates, one dashboard for all of them.",
  },
  {
    when: "Later",
    h: "Ready-for-listing badge",
    p: "An embeddable badge for project sites showing live readiness and verified circulating supply, backed by the owner's signature.",
  },
];

export function Roadmap() {
  return (
    <section id="next" className="mx-auto max-w-[1120px] px-5 py-20">
      <div className="mx-auto max-w-[640px] text-center">
        <h2 className="text-[clamp(2rem,4.5vw,2.75rem)] font-extrabold tracking-[-0.04em]">What comes next</h2>
        <p className="mt-3 text-mute">Planned upgrades. Not built yet, and listed in the order we&apos;d ship them.</p>
      </div>
      <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {NEXT.map((x) => (
          <div key={x.h} className="card p-6">
            <span className={`label ${x.when === "Next" ? "text-gecko" : ""}`}>{x.when}</span>
            <h3 className="mt-2 text-lg font-extrabold leading-snug tracking-tight">{x.h}</h3>
            <p className="mt-2 text-sm leading-relaxed text-mute">{x.p}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
