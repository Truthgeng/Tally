"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

type C = {
  mint: string;
  name: string;
  symbol: string;
  image: string | null;
  liquidityUsd: number;
  volume24h: number;
  poolCreatedAt: string;
};

const usd = (n: number) =>
  n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${Math.round(n)}`;

export function Scout() {
  const [items, setItems] = useState<C[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch("/api/scout")
      .then((r) => r.json())
      .then((j) => (j.error ? setErr(j.error) : setItems(j.candidates)))
      .catch((e) => setErr(String(e)));
  }, []);
  return (
    <section id="unlisted" className="mx-auto max-w-[1120px] px-5 py-20">
      <div className="mx-auto max-w-[640px] text-center">
        <h2 className="text-[clamp(2rem,4.5vw,2.75rem)] font-extrabold leading-tight tracking-[-0.04em]">
          Trading, but not on Coingecko
        </h2>
        <p className="mt-3 text-mute">
          Tally scans Coingecko&apos;s on-chain pools for Solana tokens with real liquidity and a week of trading that
          still have no listing. Tap one and the agent gets to work.
        </p>
      </div>
      {err && <p className="card mx-auto mt-8 max-w-[640px] p-5 text-center text-sm text-mute">Couldn&apos;t load the list right now.</p>}
      <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {!items && !err && Array.from({ length: 6 }).map((_, i) => <div key={i} className="card h-[88px] animate-pulse" />)}
        {items?.map((c) => {
          const days = Math.max(1, Math.round((Date.now() - Date.parse(c.poolCreatedAt)) / 86_400_000));
          return (
            <Link key={c.mint} href={`/t/${c.mint}?run=1`} className="card rise group flex items-center gap-4 p-4 transition hover:bg-card-2">
              {c.image && !c.image.includes("missing") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.image} alt="" className="h-11 w-11 flex-none rounded-full bg-card-2" />
              ) : (
                <div className="grid h-11 w-11 flex-none place-items-center rounded-full bg-card-2 text-sm font-extrabold">
                  {c.symbol?.slice(0, 2)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate font-bold">{c.name}</div>
                <div className="mt-0.5 font-mono text-xs text-mute">
                  {usd(c.liquidityUsd)} liq · {usd(c.volume24h)} vol · {days}d
                </div>
              </div>
              <span className="text-mute transition group-hover:translate-x-0.5 group-hover:text-text">↗</span>
            </Link>
          );
        })}
      </div>
      {items && items.length === 0 && <p className="mt-6 text-center text-sm text-mute">No candidates right now.</p>}
    </section>
  );
}
