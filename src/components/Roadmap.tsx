// "What comes next": planned upgrades. Copy says plainly these are not built yet.
const NEXT: { when: string; h: string; p: string }[] = [
  {
    when: "Next",
    h: "Alerts on X",
    p: "Telegram alerts are live. Next, the same alerts as a DM on X for founders who live there, with the draft fix attached.",
  },
  {
    when: "Next",
    h: "More lock programs",
    p: "The unlock calendar reads Streamflow today. Next come Jupiter Lock and Meteora's vesting, so every common lock shows up.",
  },
  {
    when: "Next",
    h: "Weekly founder digest",
    p: "One Telegram message a week: readiness score, holder growth, liquidity and what to fix first before applying.",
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
    h: "Proofs for every check",
    p: "Supply proofs on Solana are live when the founder signs one. Next, an optional automatic proof after every supply change.",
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
        <p className="mt-3 text-mute">Telegram alerts, the unlock calendar, the listed-the-moment alert and supply proofs on Solana already shipped. These are next, in the order we&apos;d build them.</p>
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
