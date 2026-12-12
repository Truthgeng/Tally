import { Composer } from "@/components/Composer";
import { Faq } from "@/components/Faq";
import { Lines } from "@/components/Lines";
import { Logo } from "@/components/Logo";
import { Roadmap } from "@/components/Roadmap";
import { Scout } from "@/components/Scout";

const EXAMPLES = [{ label: "Try it on PTP", mint: "3R9TtxaJFdqBBYQW2z9TCpDoKmu2dWNM8BjwHWP1BAGS" }];

export default function Home() {
  return (
    <>
      <section className="relative overflow-hidden">
        <Lines />
        <div className="relative mx-auto flex min-h-[calc(100svh-4rem)] max-w-[1120px] flex-col items-center justify-center px-5 py-20 text-center">
          <div className="card inline-flex items-center gap-3 rounded-full py-2 pl-2 pr-4 text-left">
            <Logo size={34} />
            <div>
              <div className="text-sm font-extrabold">Tally</div>
              <div className="text-xs text-mute">
                <span className="text-gecko">●</span> Listing agent for Solana tokens
              </div>
            </div>
          </div>
          <h1 className="mt-8 text-[clamp(2.8rem,8vw,5.2rem)] font-extrabold leading-[1.02] tracking-[-0.045em]">
            Get your token
            <br />
            <span className="relative inline-block">
              on Coingecko.
              <svg viewBox="0 0 300 16" className="scribble absolute -bottom-2 left-[2%] h-4 w-[96%]" preserveAspectRatio="none" aria-hidden>
                <path d="M3 11c60-7 150-9 294-4" fill="none" stroke="#4BCC00" strokeWidth="4" strokeLinecap="round" />
              </svg>
            </span>
          </h1>
          <p className="mx-auto mt-7 max-w-[600px] text-[18px] leading-relaxed text-mute">
            Paste your mint and talk to the agent. It checks what Coingecko looks for, sorts out who holds your supply,
            gives you the supply endpoint they ask for, and keeps an eye on it after you list.
          </p>
          <div className="mt-9 w-full">
            <Composer examples={EXAMPLES} />
          </div>
        </div>
      </section>

      <section id="how" className="mx-auto max-w-[1120px] px-5 py-20">
        <h2 className="text-center text-[clamp(2rem,4.5vw,2.75rem)] font-extrabold tracking-[-0.04em]">What Tally does for you</h2>
        <div className="mt-10 grid gap-3 md:grid-cols-2">
          {[
            ["Tells you if you're ready", "Coingecko wants active trading on an exchange it tracks, real liquidity, a website and socials, and no live mint authority. Tally checks each one and tells you what to fix first."],
            ["Sorts out your supply", "It labels your biggest wallets: pools, vesting locks, burns, your own wallet. Wallets it can't place, it investigates on-chain, following who funded them and where their tokens came from. Then it works out circulating supply the way Coingecko counts it."],
            ["Gives you the endpoint", "Coingecko's form asks for a link that returns your circulating supply as a plain number. Tally hosts it, read live from Solana, so you don't pay a developer to build one."],
            ["Keeps watching", "About every 15 minutes it re-reads your supply and warns you on Telegram before unlocks. When tokens unlock or get burned, the endpoint updates by itself, and if Coingecko's number drifts it drafts the correction for you."],
          ].map(([h, p]) => (
            <div key={h} className="card p-7">
              <h3 className="text-xl font-extrabold tracking-tight">{h}</h3>
              <p className="mt-2 leading-relaxed text-mute">{p}</p>
            </div>
          ))}
        </div>
      </section>

      <Scout />
      <Roadmap />
      <Faq />
    </>
  );
}
