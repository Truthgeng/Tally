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

const usd = (n: number) => "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });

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
    <section id="scout" className="mx-auto max-w-[1240px] px-5 py-16">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Trading, but not on Coingecko yet</h2>
          <p className="mt-2 max-w-2xl text-mute">
            The agent scans Coingecko&apos;s on-chain pools for Solana tokens with $30k+ liquidity, $10k+ daily volume and
            at least a week of trading that still have no Coingecko listing. Pick one to prepare its listing pack.
          </p>
        </div>
      </div>
      {err && <p className="glass p-5 text-sm text-bad">Scout failed: {err}</p>}
      {!items && !err && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="glass h-[92px] animate-pulse" />
          ))}
        </div>
      )}
      {items && items.length === 0 && <p className="glass p-5 text-mute">No candidates right now. Try again later.</p>}
      {items && items.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((c) => {
            const days = Math.round((Date.now() - Date.parse(c.poolCreatedAt)) / 86_400_000);
            return (
              <Link
                key={c.mint}
                href={`/t/${c.mint}?run=1`}
                className="glass slot-in group flex items-center gap-4 p-4 transition hover:border-gecko/50"
              >
                {c.image && !c.image.includes("missing") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.image} alt="" className="h-11 w-11 flex-none rounded-full bg-white/5" />
                ) : (
                  <div className="grid h-11 w-11 flex-none place-items-center rounded-full bg-white/5 text-sm font-bold">
                    {c.symbol?.slice(0, 2)}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">
                    {c.name} <span className="text-mute">${c.symbol}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-mute">
                    <span>{usd(c.liquidityUsd)} liquidity</span>
                    <span>{usd(c.volume24h)} 24h vol</span>
                    <span>{days}d old</span>
                  </div>
                </div>
                <span className="text-gecko opacity-0 transition group-hover:opacity-100">→</span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
