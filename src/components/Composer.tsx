"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// The "talk to the agent" input used on the home page.
export function Composer({ examples }: { examples: { label: string; mint: string }[] }) {
  const [v, setV] = useState("");
  const [err, setErr] = useState("");
  const router = useRouter();
  const go = (m: string) => {
    const x = m.trim();
    if (!B58.test(x)) return setErr("That isn't a Solana mint address. It's the long contract address on your token's page.");
    router.push(`/t/${x}?run=1`);
  };
  return (
    <div id="start" className="mx-auto w-full max-w-[620px]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(v);
        }}
        className="card flex items-center gap-2 p-2 pl-5 shadow-[0_30px_60px_-30px_rgba(0,0,0,0.8)]"
      >
        <input
          value={v}
          onChange={(e) => {
            setV(e.target.value);
            setErr("");
          }}
          placeholder="Paste your token's mint address"
          spellCheck={false}
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent py-3 font-mono text-[14px] outline-none placeholder:font-sans placeholder:text-mute"
        />
        <button className="btn btn-light" type="submit" aria-label="Send to Tally">
          Ask Tally ↗
        </button>
      </form>
      {err ? (
        <p className="mt-3 text-center text-sm text-bad">{err}</p>
      ) : (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {examples.map((e) => (
            <button key={e.mint} className="pill" onClick={() => go(e.mint)}>
              {e.label}
            </button>
          ))}
          <a href="#unlisted" className="pill">
            Find unlisted tokens
          </a>
        </div>
      )}
    </div>
  );
}
