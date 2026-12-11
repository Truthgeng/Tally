"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function RunBox() {
  const [mint, setMint] = useState("");
  const [err, setErr] = useState("");
  const router = useRouter();
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const m = mint.trim();
    if (!B58.test(m)) return setErr("That doesn't look like a Solana mint address.");
    router.push(`/t/${m}?run=1`);
  };
  return (
    <>
    <form onSubmit={go} id="run" className="glass flex w-full max-w-[640px] flex-col gap-2 p-2 sm:flex-row">
      <input
        value={mint}
        onChange={(e) => {
          setMint(e.target.value);
          setErr("");
        }}
        placeholder="Paste a Solana token mint address"
        className="min-w-0 flex-1 rounded-full bg-transparent px-4 py-3 font-mono text-sm outline-none placeholder:font-sans placeholder:text-mute"
        spellCheck={false}
        autoComplete="off"
      />
      <button className="btn btn-primary justify-center" type="submit">
        Run the agent
      </button>
    </form>
    {err && <p className="mt-2 px-4 text-sm text-bad">{err}</p>}
    </>
  );
}
