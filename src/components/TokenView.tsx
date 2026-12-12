"use client";
import bs58 from "bs58";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Holder, TokenRecord, WatchEvent } from "@/lib/types";
import { Attribution } from "./Attribution";
import { Logo } from "./Logo";

// The token page is a conversation with the agent: it reports what it found,
// asks the founder what it can't know, and answers questions.

type Line = { type: "step" | "found" | "warn" | "tool"; text: string };
type Finding = { address: string; verdict: string; confidence: string; reason: string; evidence: string[] };
type Chat = {
  id: number;
  from: "me" | "tally";
  text: string;
  pending?: boolean;
  link?: { url: string; label: string };
  tools?: string[];
  findings?: Finding[];
};

const n = (v: number | null | undefined, d = 0) =>
  v === null || v === undefined ? "n/a" : v.toLocaleString("en-US", { maximumFractionDigits: d });
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const VERDICT = {
  ready: { t: "Ready to apply", c: "text-gecko" },
  almost: { t: "Almost ready", c: "text-warn" },
  not_ready: { t: "Not ready yet", c: "text-bad" },
  listed: { t: "Already on Coingecko", c: "text-gecko" },
} as const;

export function TokenView({ mint, autoRun }: { mint: string; autoRun: boolean }) {
  const [rec, setRec] = useState<TokenRecord | null>(null);
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<Line[]>([]);
  const [error, setError] = useState("");
  const [chat, setChat] = useState<Chat[]>([]);
  const [answered, setAnswered] = useState<Record<string, "team" | "circ">>({});
  const started = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);
  const idc = useRef(1);

  const say = useCallback((from: Chat["from"], text: string, pending = false) => {
    const id = idc.current++;
    setChat((c) => [...c, { id, from, text, pending }]);
    return id;
  }, []);
  const replace = (id: number, text: string, link?: Chat["link"]) =>
    setChat((c) => c.map((m) => (m.id === id ? { ...m, text, pending: false, link } : m)));

  const load = useCallback(async () => {
    const r = await fetch(`/api/token/${mint}`, { cache: "no-store" });
    if (r.ok) {
      const j = (await r.json()) as TokenRecord;
      setRec(j);
      return j;
    }
    return null;
  }, [mint]);

  const run = useCallback(async () => {
    setRunning(true);
    setError("");
    setLog([]);
    try {
      const res = await fetch("/api/run", { method: "POST", body: JSON.stringify({ mint }) });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || `Run failed (${res.status})`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const raw = buf.slice(0, i);
          buf = buf.slice(i + 1);
          if (!raw.trim()) continue;
          const ev = JSON.parse(raw);
          if (ev.type === "done") await load();
          else if (ev.type === "error") setError(ev.text);
          else setLog((l) => [...l, ev]);
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }, [mint, load]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    load().then((r) => {
      if (autoRun || !r) run();
    });
  }, [load, run, autoRun]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat.length, log.length, rec?.updatedAt]);

  // ---- actions --------------------------------------------------------------

  const verify = async () => {
    say("me", "Verify with Phantom");
    const id = say("tally", "Waiting for your signature in Phantom", true);
    try {
      const s = await signAction("verify ownership", mint);
      const res = await fetch("/api/verify", { method: "POST", body: JSON.stringify(s) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      replace(id, `Confirmed. ${short(s.wallet)} signed, and it matches the token's ${j.verification.matchedAs.toLowerCase()}. You're verified as the owner.`);
      await load();
    } catch (e) {
      replace(id, `That didn't work: ${(e as Error).message}`);
    }
  };

  const answerWallet = async (h: Holder, team: boolean) => {
    say("me", team ? `Yes, ${short(h.address)} is team or treasury` : `No, ${short(h.address)} circulates`);
    if (!team) {
      setAnswered((a) => ({ ...a, [h.address]: "circ" }));
      say("tally", "Got it. It stays in circulating supply.");
      return;
    }
    const id = say("tally", "Sign the change in Phantom so I know it's you", true);
    try {
      const s = await signAction("update supply wallets", mint, [`Exclude: ${h.address} | Team or treasury wallet`]);
      const res = await fetch("/api/exclude", { method: "POST", body: JSON.stringify(s) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setAnswered((a) => ({ ...a, [h.address]: "team" }));
      const r = await load();
      const live = await fetch(`/api/supply/${mint}/circulating`, { cache: "no-store" }).then((x) => x.text()).catch(() => "");
      replace(id, `Done. ${short(h.address)} is now excluded. Your live endpoint already returns ${live ? n(Number(live)) : "the new number"}.${r ? "" : ""}`);
    } catch (e) {
      replace(id, `That didn't work: ${(e as Error).message}`);
    }
  };

  const checkNow = async () => {
    say("me", "Check my supply now");
    const id = say("tally", "Re-reading supply from Solana", true);
    const res = await fetch(`/api/watch/${mint}`, { method: "POST" }).then((r) => r.json()).catch(() => null);
    const ev: WatchEvent[] = res?.events ?? [];
    replace(id, ev.length ? ev.map((e) => `${e.title}. ${e.detail}`).join("\n\n") : "Couldn't run the check, try again.");
    await load();
  };

  const linkTelegram = async () => {
    say("me", "Get alerts on Telegram");
    const id = say("tally", "Sign in Phantom so I know the alerts go to the owner", true);
    try {
      const s = await signAction("link telegram", mint);
      const res = await fetch("/api/telegram/link", { method: "POST", body: JSON.stringify(s) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      replace(
        id,
        `Signed. Open @${j.bot} and tap Start. The link works once and expires in 30 minutes. After that I'll message you there when supply moves, an unlock is close, or Coingecko lists you.`,
        { url: j.url, label: `Open @${j.bot}` },
      );
      const poll = setInterval(async () => {
        const r = await load();
        if (r?.telegram) {
          clearInterval(poll);
          say("tally", `Telegram is linked${r.telegram.username ? ` to @${r.telegram.username}` : ""}. Alerts are on.`);
        }
      }, 4000);
      setTimeout(() => clearInterval(poll), 5 * 60_000);
    } catch (e) {
      replace(id, `That didn't work: ${(e as Error).message}`);
    }
  };

  const ask = async (raw: string) => {
    let q = raw.trim();
    if (!q) return;
    // A bare address is a wallet to investigate (use "Check another token" for mints).
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)) q = `Investigate this wallet: ${q}`;
    say("me", q);
    const id = say("tally", "Thinking", true);
    const history = chat.filter((m) => !m.pending && m.text).reduce<{ q: string; a: string }[]>((acc, m, i, arr) => {
      if (m.from === "me" && arr[i + 1]?.from === "tally") acc.push({ q: m.text, a: arr[i + 1].text });
      return acc;
    }, []);
    const patch = (p: Partial<Chat>) => setChat((c) => c.map((m) => (m.id === id ? { ...m, ...p } : m)));
    const tools: string[] = [];
    try {
      const res = await fetch("/api/ask", { method: "POST", body: JSON.stringify({ mint, question: q, history }) });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || "I couldn't answer that.");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          const ev = JSON.parse(line);
          if (ev.type === "tool") {
            tools.push(ev.text);
            patch({ text: "Investigating", tools: [...tools] });
          } else if (ev.type === "answer") {
            patch({ text: ev.text, pending: false, tools: [...tools], findings: ev.findings ?? [] });
          }
        }
      }
      if (tools.length) await load();
    } catch (e) {
      patch({ text: (e as Error).message, pending: false });
    }
  };

  const recordProof = async () => {
    say("me", "Record proof on Solana");
    const id = say("tally", "Taking a fresh supply snapshot", true);
    const patch = (p: Partial<Chat>) => setChat((c) => c.map((m) => (m.id === id ? { ...m, ...p } : m)));
    try {
      const p = phantom();
      if (!p) throw new Error("Phantom isn't installed in this browser.");
      const { publicKey } = await p.connect();
      const wallet = publicKey.toString();
      const res = await fetch("/api/proof/prepare", { method: "POST", body: JSON.stringify({ mint, wallet }) });
      const prep = await res.json();
      if (!res.ok) throw new Error(prep.error);
      patch({ text: "Approve the transaction in Phantom. It only writes a note on Solana and costs about 0.000005 SOL." });
      const { Transaction, TransactionInstruction, PublicKey } = await import("@solana/web3.js");
      const { Buffer } = await import("buffer");
      const tx = new Transaction({ feePayer: new PublicKey(wallet), blockhash: prep.blockhash, lastValidBlockHeight: prep.lastValidBlockHeight });
      tx.add(new TransactionInstruction({ programId: new PublicKey(prep.memoProgram), keys: [{ pubkey: new PublicKey(wallet), isSigner: true, isWritable: false }], data: Buffer.from(prep.memo, "utf8") }));
      const { signature } = await p.signAndSendTransaction(tx);
      patch({ text: "Sent. Checking it on Solana mainnet" });
      const c2 = await fetch("/api/proof/confirm", { method: "POST", body: JSON.stringify({ mint, signature }) });
      const j = await c2.json();
      if (!c2.ok) throw new Error(j.error);
      patch({
        pending: false,
        text: `Recorded on Solana. Circulating supply ${n(prep.circulating)} is now fixed on-chain with fingerprint ${prep.hash.slice(0, 12)}…, signed by your wallet. Anyone can check it.`,
        link: { url: `https://solscan.io/tx/${signature}`, label: "View on Solscan" },
      });
      await load();
    } catch (e) {
      patch({ pending: false, text: `That didn't work: ${(e as Error).message}` });
    }
  };

  const leaveOut = (f: Finding) =>
    answerWallet({ address: f.address, pct: rec?.report.holders.find((h) => h.address === f.address)?.pct ?? 0 } as Holder, true);

  const r = rec?.report;
  const askWallets = r && rec ? r.holders.filter((h) => h.circulating === "ask" && !rec.excluded.some((x) => x.address === h.address) && !answered[h.address]).slice(0, 3) : [];

  return (
    <div className="mx-auto flex min-h-[calc(100svh-4rem)] max-w-[760px] flex-col px-4 pt-8">
      <div className="flex-1 space-y-5 pb-44">
        <Me text={`Check ${short(mint)}`} />

        <Tally>
          <WorkCard log={log} running={running} error={error} hasReport={!!r} />
        </Tally>

        {r && rec && !running && (
          <>
            <Tally delay={0}>
              <TokenCard rec={rec} />
            </Tally>

            <Tally delay={1}>
              <Fixes rec={rec} />
            </Tally>

            <Tally delay={2}>
              <SupplyCard rec={rec} />
            </Tally>

            {r.holders.some((h) => h.agent) && (
              <Tally delay={2}>
                <InvestigationCard rec={rec} />
              </Tally>
            )}

            <Tally delay={3}>
              {rec.verification ? (
                <p>
                  You&apos;re verified as the owner ({short(rec.verification.wallet)}, {rec.verification.matchedAs.toLowerCase()}).
                </p>
              ) : r.owners.length ? (
                <div>
                  <p>
                    Before I publish anything in your name, prove this token is yours. Sign a message with the wallet that
                    launched it. Nothing moves and it costs nothing.
                  </p>
                  <p className="mt-2 text-sm text-mute">
                    I&apos;ll accept: {r.owners.map((o) => `${short(o.wallet)} (${o.why.toLowerCase()})`).join(", ")}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button className="btn btn-light" onClick={verify}>
                      Verify with Phantom
                    </button>
                  </div>
                </div>
              ) : (
                <p>I couldn&apos;t find the wallet that launched this token, so ownership can&apos;t be verified yet.</p>
              )}
            </Tally>

            {askWallets.map((h, i) => (
              <Tally key={h.address} delay={4 + i}>
                <p>
                  <a href={`https://solscan.io/account/${h.address}`} target="_blank" rel="noreferrer" className="font-mono text-gecko hover:underline">
                    {short(h.address)}
                  </a>{" "}
                  holds {n(h.pct, 2)}% of supply. It looks like {aOrAn(h.clsLabel)} <b>{h.clsLabel.toLowerCase()}</b>. Is it a team
                  or treasury wallet?
                </p>
                {h.agent ? (
                  <p className="mt-1 text-sm text-mute">
                    I looked into it: {h.agent.reason}
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-mute">Coingecko leaves team and treasury wallets out of circulating supply.</p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button className="btn btn-light" disabled={!rec.verification} onClick={() => answerWallet(h, true)}>
                    Yes, leave it out
                  </button>
                  <button className="btn btn-line" onClick={() => answerWallet(h, false)}>
                    No, it circulates
                  </button>
                </div>
                {!rec.verification && <p className="mt-2 text-xs text-mute">Verify ownership first to change supply.</p>}
              </Tally>
            ))}

            <Tally delay={6}>
              <ProofCard rec={rec} onRecord={recordProof} />
            </Tally>

            <Tally delay={6}>
              <Endpoints rec={rec} />
            </Tally>

            <Tally delay={7}>
              <Pack rec={rec} />
            </Tally>

            {!!r.unlocks?.length && (
              <Tally delay={8}>
                <UnlocksCard rec={rec} />
              </Tally>
            )}

            <Tally delay={8}>
              <WatchCard rec={rec} onCheck={checkNow} onTelegram={linkTelegram} />
            </Tally>

            <Tally delay={9}>
              <SourcesCard rec={rec} />
            </Tally>
          </>
        )}

        {chat.map((m) =>
          m.from === "me" ? (
            <Me key={m.id} text={m.text} />
          ) : (
            <Tally key={m.id}>
              {!!m.tools?.length && (
                <ol className="mb-3 space-y-1 font-mono text-[12px] text-gecko/80">
                  {m.tools.map((t, i) => (
                    <li key={i} className="rise flex items-center gap-2">
                      {m.pending && i === m.tools!.length - 1 ? <Spinner /> : <span className="w-4 text-center">↳</span>}
                      {t}
                    </li>
                  ))}
                </ol>
              )}
              {m.pending ? (
                <Pending text={m.tools?.length ? "Still digging" : m.text} />
              ) : (
                <>
                  <p className="whitespace-pre-line">{m.text}</p>
                  {m.findings?.map((f) => (
                    <FindingRow
                      key={f.address}
                      f={f}
                      canLeaveOut={!!rec?.verification && (f.verdict === "team" || f.verdict === "treasury") && !rec?.excluded.some((x) => x.address === f.address)}
                      onLeaveOut={() => leaveOut(f)}
                    />
                  ))}
                  {m.link && (
                    <a href={m.link.url} target="_blank" rel="noreferrer" className="btn btn-green mt-4 inline-flex">
                      {m.link.label} ↗
                    </a>
                  )}
                </>
              )}
            </Tally>
          ),
        )}
        <div ref={bottom} />
      </div>

      <Dock disabled={running || !r} onAsk={ask} onRerun={run} running={running} />
    </div>
  );
}

// ---- chat shell -------------------------------------------------------------

function Tally({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  return (
    <div className="rise flex gap-3" style={{ animationDelay: `${delay * 90}ms` }}>
      <div className="pt-1">
        <Logo size={28} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 text-sm font-extrabold">Tally</div>
        <div className="card p-4 leading-relaxed sm:p-5">{children}</div>
      </div>
    </div>
  );
}

function Me({ text }: { text: string }) {
  return (
    <div className="rise flex justify-end">
      <div className="max-w-[80%] rounded-[20px] rounded-br-md bg-[#ededed] px-4 py-2.5 font-semibold text-[#111]">{text}</div>
    </div>
  );
}

function Pending({ text }: { text: string }) {
  return (
    <p className="text-mute">
      {text}
      <span className="dots ml-1">
        <span>.</span>
        <span>.</span>
        <span>.</span>
      </span>
    </p>
  );
}

function Dock({ disabled, onAsk, onRerun, running }: { disabled: boolean; onAsk: (q: string) => void; onRerun: () => void; running: boolean }) {
  const [v, setV] = useState("");
  const chips = ["Investigate my biggest unclear wallet", "What should I fix first?", "Explain my circulating supply", "Am I ready to apply?"];
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-ink via-ink to-transparent pt-10">
      <div className="mx-auto max-w-[760px] px-4 pb-5">
        <div className="mb-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {chips.map((c) => (
            <button key={c} className="pill" disabled={disabled} onClick={() => onAsk(c)}>
              {c}
            </button>
          ))}
          <button className="pill" disabled={running} onClick={onRerun}>
            {running ? "Running…" : "Run the agent again"}
          </button>
          <Link href="/" className="pill">
            Check another token
          </Link>
        </div>
        <form
          className="card flex items-center gap-2 p-2 pl-5"
          onSubmit={(e) => {
            e.preventDefault();
            onAsk(v);
            setV("");
          }}
        >
          <input
            value={v}
            onChange={(e) => setV(e.target.value)}
            disabled={disabled}
            placeholder={disabled ? "Tally is working…" : "Ask Tally, or paste a wallet to investigate"}
            className="min-w-0 flex-1 bg-transparent py-2.5 outline-none placeholder:text-mute"
          />
          <button className="btn btn-light px-4 py-2.5" disabled={disabled || !v.trim()} aria-label="Send">
            ↑
          </button>
        </form>
      </div>
    </div>
  );
}

// ---- agent messages -----------------------------------------------------------

function WorkCard({ log, running, error, hasReport }: { log: Line[]; running: boolean; error: string; hasReport: boolean }) {
  const [open, setOpen] = useState(false);
  const steps = log.filter((l) => l.type === "step");
  if (!running && !log.length && !error) return <p>{hasReport ? "Here's my last check on this token." : "Starting"}</p>;
  if (!running && !error) {
    return (
      <div>
        <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-3 text-left">
          <span className="flex items-center gap-2">
            <Tick /> Checked it in {steps.length} steps.
          </span>
          <span className="text-sm text-mute">{open ? "Hide" : "Show my work"}</span>
        </button>
        {open && <Steps log={log} running={false} />}
      </div>
    );
  }
  return (
    <div>
      <p>{error ? "I hit a problem." : "On it. Here's what I'm doing:"}</p>
      <Steps log={log} running={running} />
      {error && <p className="mt-3 text-bad">{error}</p>}
    </div>
  );
}

function Steps({ log, running }: { log: Line[]; running: boolean }) {
  let lastStep = -1;
  log.forEach((l, i) => l.type === "step" && (lastStep = i));
  return (
    <ol className="mt-3 space-y-1.5 text-[14px]">
      {log.map((l, i) =>
        l.type === "step" ? (
          <li key={i} className="rise flex items-center gap-2.5 pt-1">
            {running && i === lastStep ? <Spinner /> : <Tick />}
            <span>{l.text}</span>
          </li>
        ) : (
          <li
            key={i}
            className={`rise break-words font-mono text-[12px] ${l.type === "tool" ? "pl-[42px] text-gecko/80" : "pl-[26px]"} ${l.type === "warn" ? "text-warn" : l.type === "tool" ? "" : "text-mute"}`}
          >
            {l.type === "tool" ? `↳ ${l.text}` : l.text}
          </li>
        ),
      )}
    </ol>
  );
}

function TokenCard({ rec }: { rec: TokenRecord }) {
  const r = rec.report;
  const v = VERDICT[r.verdict];
  return (
    <div>
      <div className="flex items-center gap-4">
        {r.token.image && !r.token.image.includes("missing") ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={r.token.image} alt="" className="h-12 w-12 flex-none rounded-full bg-card-2" />
        ) : (
          <div className="grid h-12 w-12 flex-none place-items-center rounded-full bg-card-2 font-extrabold">{r.token.symbol.slice(0, 2)}</div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-extrabold tracking-tight">
            {r.token.name} <span className="text-mute">${r.token.symbol}</span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-mute">
            <Copy text={r.token.mint} label={short(r.token.mint)} />
            <span>Solana</span>
            <span>·</span>
            <span>{r.market.coingeckoId ? "On Coingecko" : "Not on Coingecko"}</span>
          </div>
        </div>
        <Ring score={r.score} />
      </div>
      <div className="mt-5 rounded-2xl bg-card-2 p-4">
        <div className={`text-xl font-extrabold tracking-tight ${v.c}`}>{v.t}</div>
        <p className="mt-1.5 text-[15px] text-text/90">
          {r.ai?.memo ?? `Readiness score ${r.score} out of 100. The fixes are below.`}
        </p>
      </div>
    </div>
  );
}

function Fixes({ rec }: { rec: TokenRecord }) {
  const [all, setAll] = useState(false);
  const checks = rec.report.checks;
  const todo = checks.filter((c) => c.status !== "pass" && c.weight > 0).sort((a, b) => b.weight - a.weight);
  const list = all ? checks : todo;
  return (
    <div>
      <p>{todo.length ? `${todo.length} thing${todo.length > 1 ? "s" : ""} to sort out, most important first:` : "Nothing blocking. Every check I can run passes."}</p>
      <ul className="mt-3 space-y-2">
        {list.map((c) => (
          <li key={c.id} className="flex gap-3 rounded-2xl bg-card-2 p-3.5">
            <Dot s={c.status} />
            <div>
              <div className="font-bold">{c.label}</div>
              <div className="mt-0.5 text-sm text-mute">{c.detail}</div>
            </div>
          </li>
        ))}
      </ul>
      <button className="mt-3 text-sm text-mute underline-offset-4 hover:text-text hover:underline" onClick={() => setAll((a) => !a)}>
        {all ? "Show only the fixes" : `See all ${checks.length} checks`}
      </button>
    </div>
  );
}

function SupplyCard({ rec }: { rec: TokenRecord }) {
  const [open, setOpen] = useState(false);
  const s = rec.report.supply;
  const base = rec.report.chain.supply || 1;
  const seg = [
    { k: "Circulating", v: s.circulating, c: "bg-gecko" },
    { k: "Locked or vesting", v: s.locked, c: "bg-warn" },
    { k: "Left out by you", v: s.confirmedExcluded, c: "bg-mute" },
    { k: "Burned", v: s.burned, c: "bg-bad" },
  ];
  return (
    <div>
      <p>
        By Coingecko&apos;s rules your circulating supply is <b className="text-gecko">{n(s.circulating)}</b> out of {n(s.total)} total.
      </p>
      <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-card-2">
        {seg.map((x) => (x.v > 0 ? <div key={x.k} className={x.c} style={{ width: `${(x.v / base) * 100}%` }} title={x.k} /> : null))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {seg.map((x) => (
          <span key={x.k} className="flex items-center gap-2 text-mute">
            <span className={`h-2 w-2 rounded-full ${x.c}`} />
            {x.k} <span className="font-mono text-text">{n(x.v)}</span>
          </span>
        ))}
      </div>
      {s.pendingReview > 0 && (
        <p className="mt-3 text-sm text-warn">
          {n(s.pendingReview)} sits in wallets I need you to confirm. I&apos;ll ask about them below.
        </p>
      )}
      <button className="mt-3 text-sm text-mute underline-offset-4 hover:text-text hover:underline" onClick={() => setOpen((o) => !o)}>
        {open ? "Hide the holders" : `Show who holds it (top ${rec.report.holders.length})`}
      </button>
      {open && (
        <ul className="mt-3 divide-y divide-line rounded-2xl bg-card-2">
          {rec.report.holders.map((h) => (
            <li key={h.address} className="flex items-center gap-3 px-4 py-3 text-sm">
              <a href={`https://solscan.io/account/${h.address}`} target="_blank" rel="noreferrer" className="w-24 flex-none font-mono text-mute hover:text-text">
                {short(h.address)}
              </a>
              <span className="min-w-0 flex-1 truncate" title={h.evidence.map((e) => e.text).join(" · ")}>
                {h.clsLabel}
              </span>
              <span className="w-16 flex-none text-right font-mono">{n(h.pct, 2)}%</span>
              <span className={`w-20 flex-none text-right text-xs ${h.circulating === true ? "text-gecko" : "text-warn"}`}>
                {h.circulating === true ? "circulating" : h.circulating === false ? "left out" : "confirm"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Endpoints({ rec }: { rec: TokenRecord }) {
  const [o, setO] = useState("");
  useEffect(() => setO(window.location.origin), []);
  return (
    <div>
      <p>
        Here&apos;s the supply endpoint for Coingecko&apos;s form. Each call re-reads Solana, so unlocks and burns show up
        without you touching anything.
      </p>
      <div className="mt-4 space-y-2">
        {[
          ["Circulating supply", `${o}/api/supply/${rec.mint}/circulating`],
          ["Total supply", `${o}/api/supply/${rec.mint}/total`],
        ].map(([k, u]) => (
          <div key={k} className="flex items-center gap-3 rounded-2xl bg-card-2 p-3.5">
            <div className="min-w-0 flex-1">
              <div className="label">{k}</div>
              <a href={u} target="_blank" rel="noreferrer" className="block truncate font-mono text-[13px] text-gecko hover:underline">
                {u}
              </a>
            </div>
            <Copy text={u} label="Copy" />
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-mute">{rec.verification ? "Published with the token owner's signature." : "Not yet signed by the token's owner."}</p>
    </div>
  );
}

function Pack({ rec }: { rec: TokenRecord }) {
  const [open, setOpen] = useState(false);
  const [o, setO] = useState("");
  useEffect(() => setO(window.location.origin), []);
  const r = rec.report;
  const uncirc = [
    ...r.holders.filter((h) => h.cls === "lock" && !(r.unlocks?.length && /^streamflow/i.test(h.clsLabel))).map((h) => `${h.address} (${h.clsLabel})`),
    ...(r.unlocks ?? []).map((u) => `${u.stream} (Streamflow stream, ${n(u.lockedNow)} locked)`),
    ...rec.excluded.map((x) => `${x.address} (${x.reason})`),
  ];
  const fields: [string, string][] = [
    ["Name", r.token.name],
    ["Ticker", r.token.symbol],
    ["Chain", "Solana"],
    ["Contract address", r.token.mint],
    ["Decimals", String(r.token.decimals)],
    ["Max supply", r.chain.mintAuthority ? "Not fixed (mint authority is live)" : n(r.chain.supply, 9)],
    ["Total supply", n(r.supply.total, 9)],
    ["Circulating supply", n(r.supply.circulating, 9)],
    ["Circulating supply API", `${o}/api/supply/${r.token.mint}/circulating`],
    ["Total supply API", `${o}/api/supply/${r.token.mint}/total`],
    ["Burn wallets", r.holders.filter((h) => h.cls === "burn").map((h) => h.address).join("\n") || "None"],
    ["Locked / treasury wallets", uncirc.join("\n") || "None"],
    ["Explorer", `https://solscan.io/token/${r.token.mint}`],
    ["Pools", r.market.pools.slice(0, 3).map((p) => `https://www.geckoterminal.com/solana/pools/${p.address}`).join("\n") || "None yet"],
    ["Website", r.info.websites.join("\n") || "[Add your website]"],
    ["X", r.info.twitter ? `https://x.com/${r.info.twitter}` : "[Add your X account]"],
  ];
  return (
    <div>
      <p>Your listing pack is ready: every answer for Coingecko&apos;s listing and supply forms, plus a project description. You review it and submit it yourself.</p>
      <button className="btn btn-light mt-4" onClick={() => setOpen((x) => !x)}>
        {open ? "Close the pack" : "Open listing pack"}
      </button>
      {open && (
        <div className="rise mt-4 space-y-2">
          {fields.map(([k, v]) => (
            <div key={k} className="flex items-start gap-3 rounded-2xl bg-card-2 p-3.5">
              <div className="min-w-0 flex-1">
                <div className="label">{k}</div>
                <div className="mt-0.5 whitespace-pre-wrap break-all font-mono text-[13px]">{v}</div>
              </div>
              <Copy text={v} label="Copy" />
            </div>
          ))}
          <div className="rounded-2xl bg-card-2 p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="label">Project description · third person, 400+ characters</div>
              <Copy text={r.ai?.description ?? ""} label="Copy" />
            </div>
            <p className="mt-2 text-[15px] leading-relaxed">{r.ai?.description || "Run the agent again to draft this."}</p>
            {r.ai?.description && <p className="mt-2 text-xs text-mute">{r.ai.description.length} characters. AI draft from Coingecko&apos;s token info: check every line before you send it.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function ProofCard({ rec, onRecord }: { rec: TokenRecord; onRecord: () => void }) {
  const p = rec.proofs?.[0];
  return (
    <div>
      <p>
        {p
          ? "Your supply is on record on Solana. The transaction carries a fingerprint of the exact numbers below, signed by your wallet, so nobody can quietly change them later."
          : "Put your supply on record on Solana. You sign one small transaction that writes a fingerprint of your supply numbers on mainnet, so anyone can check them and nobody can quietly change them later."}
      </p>
      {p && (
        <div className="mt-4 rounded-2xl bg-card-2 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="text-gecko">Proof on Solana</b>
            <span className="text-xs text-mute">{new Date(p.at).toLocaleString()}</span>
          </div>
          <div className="mt-2 grid gap-1 font-mono text-xs text-mute">
            <span>circulating {n(p.circulating)} · total {n(p.total)}</span>
            <span className="break-all">sha256 {p.hash}</span>
            <span>tx {p.signature.slice(0, 10)}…{p.signature.slice(-6)}{p.slot ? ` · slot ${n(p.slot)}` : ""}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <a className="btn btn-green" href={`https://solscan.io/tx/${p.signature}`} target="_blank" rel="noreferrer">View on Solscan ↗</a>
            <a className="btn btn-line" href={`/api/proof/${rec.mint}`} target="_blank" rel="noreferrer">Check the record</a>
          </div>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button className={p ? "btn btn-line" : "btn btn-light"} disabled={!rec.verification} onClick={onRecord}>
          {p ? "Record a new proof" : "Record proof on Solana"}
        </button>
        {!rec.verification && <span className="text-xs text-mute">Verify ownership first.</span>}
      </div>
    </div>
  );
}

function FindingRow({ f, canLeaveOut, onLeaveOut }: { f: Finding; canLeaveOut: boolean; onLeaveOut: () => void }) {
  const tone = f.verdict === "team" || f.verdict === "treasury" ? "text-warn" : f.verdict === "unclear" ? "text-mute" : "text-gecko";
  return (
    <div className="mt-3 rounded-2xl bg-card-2 p-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <a href={`https://solscan.io/account/${f.address}`} target="_blank" rel="noreferrer" className="font-mono text-gecko hover:underline">
          {short(f.address)}
        </a>
        <span className={`pill flex-none capitalize ${tone}`}>
          {f.verdict} · {f.confidence}
        </span>
      </div>
      <ul className="mt-2 space-y-1 font-mono text-xs text-mute">
        {f.evidence.map((e, i) => (
          <li key={i}>· {e}</li>
        ))}
      </ul>
      {canLeaveOut && (
        <button className="btn btn-light mt-3" onClick={onLeaveOut}>
          Leave it out of circulating supply
        </button>
      )}
    </div>
  );
}

function InvestigationCard({ rec }: { rec: TokenRecord }) {
  const r = rec.report;
  const looked = r.holders.filter((h) => h.agent);
  const inv = r.investigation;
  const tone = (v: string) => (v === "team" || v === "treasury" ? "text-warn" : v === "unclear" ? "text-mute" : "text-gecko");
  return (
    <div>
      <p>
        I couldn&apos;t label {looked.length === 1 ? "one wallet" : `${looked.length} wallets`} from the data alone, so I investigated them on-chain
        {inv?.toolCalls ? ` (${inv.toolCalls} lookups)` : ""}: who funded them, where their tokens came from and what else they hold.
      </p>
      <div className="mt-4 space-y-2">
        {looked.map((h) => (
          <details key={h.address} className="rounded-2xl bg-card-2 p-4 text-sm">
            <summary className="flex cursor-pointer list-none items-start justify-between gap-3">
              <span className="min-w-0">
                <a href={`https://solscan.io/account/${h.address}`} target="_blank" rel="noreferrer" className="font-mono text-gecko hover:underline">
                  {short(h.address)}
                </a>{" "}
                <span className="text-mute">· {n(h.pct, 2)}%</span>
                <span className="mt-1 block">{h.agent!.reason}</span>
              </span>
              <span className={`pill flex-none capitalize ${tone(h.agent!.verdict)}`}>{h.agent!.verdict}</span>
            </summary>
            <ul className="mt-3 space-y-1 border-t border-line pt-3 font-mono text-xs text-mute">
              {h.agent!.evidence.map((e, i) => (
                <li key={i}>· {e}</li>
              ))}
              <li className="pt-1 not-italic">Confidence: {h.agent!.confidence}</li>
            </ul>
          </details>
        ))}
      </div>
      <p className="mt-2 text-xs text-mute">Proven facts update the supply on their own. Team or treasury calls wait for you to confirm.</p>
    </div>
  );
}

function UnlocksCard({ rec }: { rec: TokenRecord }) {
  const us = rec.report.unlocks ?? [];
  const sym = rec.report.token.symbol;
  const locked = us.reduce((a, u) => a + u.lockedNow, 0);
  const upcoming = us
    .flatMap((u) => u.next.map((x) => ({ ...x, stream: u.stream, name: u.name })))
    .sort((a, b) => a.at - b.at)
    .slice(0, 6);
  const total = rec.report.supply.total || 1;
  return (
    <div>
      <p>
        {us.length === 1 ? "One Streamflow vesting stream still holds" : `${us.length} Streamflow vesting streams still hold`} {n(locked)} {sym} ({n((locked / total) * 100, 2)}% of
        supply). Here&apos;s what unlocks next. I&apos;ll warn you 48 hours before each one.
      </p>
      {upcoming.length ? (
        <div className="mt-4 overflow-hidden rounded-2xl bg-card-2">
          {upcoming.map((x, i) => {
            const d = new Date(x.at * 1000);
            const days = Math.round((x.at * 1000 - Date.now()) / 86_400_000);
            return (
              <div key={i} className="flex items-center gap-4 border-b border-line px-4 py-3 text-sm last:border-0">
                <div className="w-14 flex-none text-center">
                  <div className="text-[11px] uppercase text-mute">{d.toLocaleString("en-US", { month: "short" })}</div>
                  <div className="text-lg font-extrabold leading-none">{d.getDate()}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">
                    {n(x.amount)} {sym}
                  </div>
                  <a href={`https://solscan.io/account/${x.stream}`} target="_blank" rel="noreferrer" className="block truncate font-mono text-xs text-mute hover:text-text">
                    {x.name || "Stream"} · {short(x.stream)}
                  </a>
                </div>
                <span className={`pill flex-none ${days <= 2 ? "text-warn" : "text-mute"}`}>{days <= 0 ? "today" : `in ${days}d`}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-3 text-sm text-mute">No more unlocks scheduled. Everything left is already unlocked or cancelled.</p>
      )}
      <p className="mt-2 text-xs text-mute">Read from Streamflow on Solana. Only tokens still locked are left out of circulating supply, so each unlock adds to it on the day.</p>
    </div>
  );
}

function WatchCard({ rec, onCheck, onTelegram }: { rec: TokenRecord; onCheck: () => void; onTelegram: () => void }) {
  const last = rec.watch.events[0];
  const listed = !!rec.report.market.coingeckoId;
  return (
    <div>
      <p>
        I re-check this token about every 15 minutes on my own.{" "}
        {listed ? "Each time I compare your supply with what Coingecko shows." : "The moment Coingecko lists it, I'll tell you and start comparing supply."}
      </p>
      {last && (
        <div className="mt-4 rounded-2xl bg-card-2 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b
              className={
                last.kind === "cg_drift" || last.kind === "error" ? "text-bad" : last.kind === "supply_change" || last.kind === "unlock_soon" ? "text-warn" : "text-gecko"
              }
            >
              {last.title}
            </b>
            <span className="text-xs text-mute">{new Date(last.at).toLocaleString()}</span>
          </div>
          <p className="mt-1 text-mute">{last.detail}</p>
          {last.draft && (
            <details className="mt-2">
              <summary className="cursor-pointer text-gecko">Draft supply update for Coingecko</summary>
              <pre className="mt-2 whitespace-pre-wrap font-mono text-xs">{last.draft}</pre>
              <div className="mt-2">
                <Copy text={last.draft} label="Copy draft" />
              </div>
            </details>
          )}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {rec.telegram ? (
          <span className="pill text-gecko">Telegram alerts on{rec.telegram.username ? ` · @${rec.telegram.username}` : ""}</span>
        ) : (
          <button className="btn btn-light" disabled={!rec.verification} onClick={onTelegram}>
            Get alerts on Telegram
          </button>
        )}
        <button className="btn btn-line" onClick={onCheck}>
          Check now
        </button>
      </div>
      {!rec.verification && !rec.telegram && <p className="mt-2 text-xs text-mute">Verify ownership first to get alerts.</p>}
    </div>
  );
}

function SourcesCard({ rec }: { rec: TokenRecord }) {
  const [open, setOpen] = useState(false);
  const r = rec.report;
  return (
    <div className="text-sm">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-3 text-left">
        <span>
          Every number above came from {r.sources.length} Coingecko API calls and Solana mainnet, checked {new Date(r.runAt).toLocaleString()}.
        </span>
        <span className="flex-none text-mute">{open ? "Hide" : "Sources"}</span>
      </button>
      {open && (
        <ul className="mt-3 space-y-1 font-mono text-xs text-mute">
          {r.sources.map((s, i) => (
            <li key={i} className="break-all">
              {s.label}: {s.url.replace("https://pro-api.coingecko.com/api/v3", "")}
            </li>
          ))}
          <li>Solana RPC: mint account, holder accounts, recent transactions, launch transaction</li>
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Attribution compact />
        <a className="text-mute hover:text-text" href={`https://www.geckoterminal.com/solana/tokens/${rec.mint}`} target="_blank" rel="noreferrer">
          GeckoTerminal ↗
        </a>
        <a className="text-mute hover:text-text" href={`https://solscan.io/token/${rec.mint}`} target="_blank" rel="noreferrer">
          Solscan ↗
        </a>
      </div>
    </div>
  );
}

// ---- bits -------------------------------------------------------------------

function phantom(): any {
  const w = window as any;
  return w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : null);
}

async function signAction(action: string, mint: string, extra: string[] = []) {
  const p = phantom();
  if (!p) throw new Error("Phantom isn't installed in this browser. Open the page in a browser with Phantom, or in Phantom's own browser.");
  const { publicKey } = await p.connect();
  const wallet = publicKey.toString();
  const message = [
    `Tally: ${action}`,
    `Token: ${mint}`,
    `Wallet: ${wallet}`,
    `Issued: ${new Date().toISOString()}`,
    ...extra,
    "",
    "Signing proves you control this wallet. It is not a transaction and costs nothing.",
  ].join("\n");
  const { signature } = await p.signMessage(new TextEncoder().encode(message), "utf8");
  return { message, signature: bs58.encode(signature), wallet };
}

const aOrAn = (s: string) => (/^[aeiou]/i.test(s) ? "an" : "a");

function Ring({ score }: { score: number }) {
  const c = 2 * Math.PI * 22;
  const col = score >= 80 ? "#4BCC00" : score >= 55 ? "#E0A326" : "#E5534B";
  return (
    <div className="relative h-14 w-14 flex-none" title="Readiness score">
      <svg viewBox="0 0 52 52" className="h-full w-full -rotate-90">
        <circle cx="26" cy="26" r="22" fill="none" stroke="#242424" strokeWidth="5" />
        <circle cx="26" cy="26" r="22" fill="none" stroke={col} strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} style={{ transition: "stroke-dashoffset 1s ease-out" }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-sm font-extrabold">{score}</div>
    </div>
  );
}

function Copy({ text, label }: { text: string; label: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard.writeText(text).then(() => {
          setOk(true);
          setTimeout(() => setOk(false), 1200);
        })
      }
      className="pill px-2.5 py-1 text-xs"
    >
      {ok ? "Copied" : label}
    </button>
  );
}

function Dot({ s }: { s: "pass" | "warn" | "fail" }) {
  if (s === "pass")
    return (
      <span className="mt-0.5">
        <Tick />
      </span>
    );
  return <span className={`mt-1.5 h-2.5 w-2.5 flex-none rounded-full ${s === "warn" ? "bg-warn" : "bg-bad"}`} />;
}

function Tick() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" className="draw flex-none" aria-hidden>
      <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="#4BCC00" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Spinner() {
  return <span className="inline-block h-4 w-4 flex-none animate-spin rounded-full border-2 border-gecko/25 border-t-gecko" />;
}
