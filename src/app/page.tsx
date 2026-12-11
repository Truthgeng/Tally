import { HeroCanvas } from "@/components/HeroCanvas";
import { RunBox } from "@/components/RunBox";
import { Scout } from "@/components/Scout";

export default function Home() {
  return (
    <>
      <section className="mx-auto grid min-h-[calc(100svh-4rem)] max-w-[1240px] content-center gap-8 px-5 py-14 lg:grid-cols-[1.25fr_1fr]">
        <div className="min-w-0">
          <h1 className="text-[clamp(2.6rem,7vw,5.6rem)] font-extrabold leading-[0.95] tracking-[-0.04em]">
            Get your Solana token ready for Coingecko.
          </h1>
          <p className="mt-6 max-w-[620px] text-lg text-mute">
            Paste a mint. Tally checks it against what Coingecko looks for, labels every big wallet, works out circulating
            supply the Coingecko way, hosts the supply endpoint they ask for and keeps watching after you list.
          </p>
          <div className="mt-8">
            <RunBox />
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-8 gap-y-2 text-sm text-mute">
            <li>
              <b className="text-white">Solana</b> mint, holders and lock programs read on-chain
            </li>
            <li>
              <b className="text-white">Coingecko API</b> pools, holders, token info
            </li>
            <li>
              <b className="text-white">Wallet-signed</b> ownership proof
            </li>
            <li>
              <b className="text-white">Daily</b> supply watch
            </li>
          </ul>
        </div>
        <div className="relative h-[240px] min-w-0 sm:h-[300px] lg:h-[460px]">
          <HeroCanvas />
        </div>
      </section>

      <section className="mx-auto grid max-w-[1240px] gap-4 px-5 py-10 md:grid-cols-3">
        {[
          {
            h: "Checks readiness",
            p: "Is it trading on a DEX pool Coingecko tracks? Enough liquidity, volume and holders? Mint and freeze authority revoked? Website and socials? Each check shows the data behind it.",
          },
          {
            h: "Does the supply maths",
            p: "Coingecko counts circulating supply as total minus locked, vested, treasury and foundation wallets. Tally labels pools, locks, burns and team wallets, then hosts the plain-number endpoint you submit.",
          },
          {
            h: "Keeps watching",
            p: "Every day it re-reads supply from Solana. When tokens unlock or get burned, the endpoint updates by itself, and if Coingecko's number drifts it drafts the update request for you.",
          },
        ].map((x) => (
          <div key={x.h} className="glass p-6">
            <h3 className="text-lg font-semibold">{x.h}</h3>
            <p className="mt-2 text-sm leading-relaxed text-mute">{x.p}</p>
          </div>
        ))}
      </section>

      <Scout />
    </>
  );
}
