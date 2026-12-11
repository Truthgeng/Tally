"use client";
import bs58 from "bs58";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Check, Holder, TokenRecord, WatchEvent } from "@/lib/types";
import { Attribution } from "./Attribution";

type LogLine = { type: "step" | "found" | "warn" | "error"; text: string };

const n = (v: number | null | undefined, d = 2) =>
  v === null || v === undefined ? "n/a" : v.toLocaleString("en-US", { maximumFractionDigits: d });
const usd = (v: number | null | undefined) => (v === null || v === undefined ? "n/a" : "$" + n(v, v < 1 ? 8 : 0));
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

const VERDICT: Record<string, { label: string; cls: string }> = {
  ready: { label: "Ready to apply", cls: "border-gecko/50 text-gecko" },
  almost: { label: "Almost ready", cls: "border-warn/50 text-warn" },
  not_ready: { label: "Not ready yet", cls: "border-bad/50 text-bad" },
  listed: { label: "Already on Coingecko", cls: "border-gecko/50 text-gecko" },
};

const CLS_COLOR: Record<string, string> = {
  pool: "text-gecko border-gecko/40",
  curve: "text-gecko border-gecko/40",
  lock: "text-warn border-warn/40",
  burn: "text-bad border-bad/40",
  multisig: "text-[#c9a6ff] border-sol/40",
  creator: "text-[#c9a6ff] border-sol/40",
  possible_team: "text-warn border-warn/40",
  program: "text-mute",
  holder: "text-mute",
};

export function TokenView({ mint, autoRun }: { mint: string; autoRun: boolean }) {
  const [rec, setRec] = useState<TokenRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);
  const [error, setError] = useState("");
  const started = useRef(false);

  const load = useCallback(async () => {
    const r = await fetch(`/api/token/${mint}`, { cache: "no-store" });
    if (r.ok) setRec(await r.json());
    setLoading(false);
    return r.ok;
  }, [mint]);

  const run = useCallback(async () => {
    setRunning(true);
    setError("");
    setLog([]);
    try {
      const res = await fetch("/api/run", { method: "POST", body: JSON.stringify({ mint }) });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Run failed (${res.status})`);
      }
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
    load().then((ok) => {
      if (autoRun || !ok) run();
    });
  }, [load, run, autoRun]);

  const r = rec?.report;
  return (
    <div className="mx-auto max-w-[1240px] px-5 pt-10">
      {(running || log.length > 0) && <RunLog log={log} running={running} error={error} collapsed={!running && !!r} />}
      {error && !running && !log.length && <p className="glass mb-6 p-5 text-bad">{error}</p>}
      {loading && !running && <div className="glass h-40 animate-pulse" />}
      {r && rec && (
        <div className="space-y-5">
          <Header rec={rec} onRerun={run} running={running} />
          <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
            <Memo rec={rec} />
            <Ownership rec={rec} onChange={load} />
          </div>
          <Checks checks={r.checks} />
          <Supply rec={rec} />
          <Holders rec={rec} onChange={load} />
          <Application rec={rec} />
          <Watch rec={rec} onChange={load} />
          <Sources rec={rec} />
        </div>
      )}
    </div>
  );
}

function RunLog({ log, running, error, collapsed }: { log: LogLine[]; running: boolean; error: string; collapsed: boolean }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (collapsed) setOpen(false);
  }, [collapsed]);
  const steps = log.filter((l) => l.type === "step").length;
  return (
    <div className="glass mb-6 overflow-hidden">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between px-5 py-4 text-left">
        <span className="flex items-center gap-3 font-semibold">
          {running ? <Spinner /> : error ? <span className="text-bad">●</span> : <Tick />}
          {running ? "Agent working" : error ? "Agent stopped" : `Agent finished · ${steps} steps`}
        </span>
        <span className="text-sm text-mute">{open ? "Hide log" : "Show log"}</span>
      </button>
      {open && (
        <ol className="space-y-1.5 border-t border-line px-5 py-4 font-mono text-[13px]">
          {log.map((l, i) => {
            const last = i === log.length - 1 || log.slice(i + 1).every((x) => x.type !== "step");
            return (
              <li
                key={i}
                className={`slot-in flex gap-2 ${l.type === "step" ? "pt-1 text-white" : l.type === "warn" ? "pl-6 text-warn" : "pl-6 text-mute"}`}
              >
                {l.type === "step" && (running && last ? <Spinner /> : <Tick />)}
                <span className="break-all">{l.type === "warn" ? `! ${l.text}` : l.text}</span>
              </li>
            );
          })}
          {error && <li className="pt-1 text-bad">✕ {error}</li>}
        </ol>
      )}
    </div>
  );
}

function Header({ rec, onRerun, running }: { rec: TokenRecord; onRerun: () => void; running: boolean }) {
  const r = rec.report;
  const v = VERDICT[r.verdict];
  return (
    <div className="glass flex flex-wrap items-center gap-5 p-6">
      {r.token.image && !r.token.image.includes("missing") ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={r.token.image} alt="" className="h-16 w-16 flex-none rounded-full bg-white/5" />
      ) : (
        <div className="grid h-16 w-16 flex-none place-items-center rounded-full bg-white/5 text-xl font-bold">
          {r.token.symbol.slice(0, 2)}
        </div>
      )}
      <div className="min-w-0 flex-1 basis-[calc(100%-6rem)] sm:basis-auto">
        <h1 className="text-3xl font-bold tracking-tight">
          {r.token.name} <span className="text-mute">${r.token.symbol}</span>
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <Copy text={r.token.mint} label={short(r.token.mint)} mono />
          <span className={`chip ${v.cls}`}>{v.label}</span>
          {rec.verification && <span className="chip border-gecko/50 text-gecko">✓ Owner verified</span>}
          <span className="chip border-sol/40 text-[#c9a6ff]">Solana</span>
          <span className="text-mute">Checked {new Date(r.runAt).toLocaleString()}</span>
        </div>
      </div>
      <ScoreRing score={r.score} />
      <button className="btn btn-ghost" onClick={onRerun} disabled={running}>
        {running ? "Running…" : "Run again"}
      </button>
    </div>
  );
}

function ScoreRing({ score }: { score: number }) {
  const c = 2 * Math.PI * 30;
  const col = score >= 80 ? "#4BCC00" : score >= 55 ? "#F5B301" : "#FF3A33";
  return (
    <div className="relative h-20 w-20 flex-none" title="Listing readiness score">
      <svg viewBox="0 0 72 72" className="h-full w-full -rotate-90">
        <circle cx="36" cy="36" r="30" fill="none" stroke="rgba(148,163,184,.15)" strokeWidth="7" />
        <circle
          cx="36"
          cy="36"
          r="30"
          fill="none"
          stroke={col}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - score / 100)}
          style={{ transition: "stroke-dashoffset 1s ease-out" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <div className="text-center leading-none">
          <div className="text-xl font-bold">{score}</div>
          <div className="text-[10px] text-mute">/100</div>
        </div>
      </div>
    </div>
  );
}

function Memo({ rec }: { rec: TokenRecord }) {
  const r = rec.report;
  const fixes = r.checks.filter((c) => c.status !== "pass" && c.weight > 0).sort((a, b) => b.weight - a.weight);
  return (
    <section className="glass p-6">
      <h2 className="text-lg font-semibold">The agent&apos;s memo</h2>
      {r.ai?.memo ? (
        <p className="mt-3 leading-relaxed text-slate-200">{r.ai.memo}</p>
      ) : (
        <p className="mt-3 text-mute">No AI memo for this run. The checks below still apply.</p>
      )}
      {fixes.length > 0 && (
        <div className="mt-5">
          <div className="text-sm font-semibold text-mute">Fix first</div>
          <ol className="mt-2 space-y-1.5 text-sm">
            {fixes.slice(0, 4).map((f, i) => (
              <li key={f.id} className="flex gap-2">
                <span className="text-mute">{i + 1}.</span>
                <span>
                  <b>{f.label}</b>: <span className="text-mute">{f.detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

// ---- wallet helpers -------------------------------------------------------

function phantom(): any {
  const w = window as any;
  return w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : null);
}

async function signAction(action: string, mint: string, extra: string[] = []) {
  const p = phantom();
  if (!p) throw new Error("Phantom not found. Open this page in a browser with the Phantom extension, or in Phantom's in-app browser.");
  const { publicKey } = await p.connect();
  const wallet = publicKey.toString();
  const message = [
    `Tally: ${action}`,
    `Token: ${mint}`,
    `Wallet: ${wallet}`,
    `Issued: ${new Date().toISOString()}`,
    ...extra,
    "",
    "Signing this proves you control this wallet. It is not a transaction and costs nothing.",
  ].join("\n");
  const { signature } = await p.signMessage(new TextEncoder().encode(message), "utf8");
  return { message, signature: bs58.encode(signature), wallet };
}

function Ownership({ rec, onChange }: { rec: TokenRecord; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const verify = async () => {
    setBusy(true);
    setMsg("");
    try {
      const s = await signAction("verify ownership", rec.mint);
      const res = await fetch("/api/verify", { method: "POST", body: JSON.stringify(s) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setMsg("");
      onChange();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const v = rec.verification;
  return (
    <section className="glass p-6">
      <h2 className="text-lg font-semibold">Ownership</h2>
      {v ? (
        <div className="mt-3">
          <div className="flex items-center gap-2 text-gecko">
            <Tick /> Verified by the token&apos;s own wallet
          </div>
          <p className="mt-2 text-sm text-mute">
            {short(v.wallet)} signed on {new Date(v.at).toLocaleString()} · matched as: {v.matchedAs}. The supply endpoint is
            marked as published by the token&apos;s creator.
          </p>
        </div>
      ) : (
        <>
          <p className="mt-3 text-sm text-mute">
            The founder proves control by signing a message with one of these wallets. Nothing is sent on-chain.
          </p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {rec.report.owners.length ? (
              rec.report.owners.map((o) => (
                <li key={o.wallet + o.why} className="flex flex-wrap items-center gap-2">
                  <a href={o.url} target="_blank" rel="noreferrer" className="font-mono text-gecko hover:underline">
                    {short(o.wallet)}
                  </a>
                  <span className="text-mute">{o.why}</span>
                </li>
              ))
            ) : (
              <li className="text-mute">No creator wallet found for this token.</li>
            )}
          </ul>
          <button className="btn btn-primary mt-4" onClick={verify} disabled={busy || !rec.report.owners.length}>
            {busy ? "Waiting for Phantom…" : "Verify ownership with Phantom"}
          </button>
          {msg && <p className="mt-3 text-sm text-bad">{msg}</p>}
        </>
      )}
    </section>
  );
}

function Checks({ checks }: { checks: Check[] }) {
  return (
    <section className="glass p-6">
      <h2 className="text-lg font-semibold">Readiness checks</h2>
      <p className="mt-1 text-sm text-mute">
        Coingecko keeps its exact criteria private but names active trading on a tracked exchange, liquidity, team presence
        and project maturity. Thresholds marked as Tally&apos;s guide are our own.
      </p>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {checks.map((c) => (
          <div key={c.id} className="rounded-2xl border border-line p-4">
            <div className="flex items-center gap-2 font-semibold">
              <StatusDot s={c.status} /> {c.label}
            </div>
            <p className="mt-1.5 text-sm text-mute">{c.detail}</p>
            {c.source && <p className="mt-1 text-xs text-mute/70">Source: {c.source}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}

function Supply({ rec }: { rec: TokenRecord }) {
  const s = rec.report.supply;
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const circ = `${origin}/api/supply/${rec.mint}/circulating`;
  const total = `${origin}/api/supply/${rec.mint}/total`;
  const rows: [string, number, string][] = [
    ["Mint supply on Solana", rec.report.chain.supply, ""],
    ["Burned (incinerator)", -s.burned, "text-bad"],
    ["Total supply", s.total, "font-semibold"],
    ["Locked or vesting", -s.locked, "text-warn"],
    ["Excluded by founder (team, treasury)", -s.confirmedExcluded, "text-warn"],
    ["Circulating supply", s.circulating, "font-bold text-gecko"],
  ];
  return (
    <section className="glass grid gap-6 p-6 lg:grid-cols-2">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold">Circulating supply, the Coingecko way</h2>
        <p className="mt-1 text-sm text-mute">Total minus burned; circulating is total minus locked, vested, treasury and foundation wallets.</p>
        <table className="mt-4 w-full text-sm">
          <tbody>
            {rows.map(([k, v, c]) => (
              <tr key={k} className="border-b border-line last:border-0">
                <td className="py-2 text-mute">{k}</td>
                <td className={`py-2 text-right font-mono ${c}`}>{v === 0 ? "0" : n(v, 4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {s.pendingReview > 0 && (
          <p className="mt-3 rounded-xl border border-warn/30 bg-warn/5 p-3 text-sm text-warn">
            {n(s.pendingReview, 0)} tokens sit in wallets the founder should confirm. If they are team or treasury, circulating
            becomes {n(s.circulatingIfConfirmed, 0)}.
          </p>
        )}
        {rec.report.market.cgCirculating !== null && (
          <p className="mt-3 text-sm text-mute">
            Coingecko currently shows circulating {n(rec.report.market.cgCirculating, 0)}.
          </p>
        )}
      </div>
      <div className="min-w-0">
        <h3 className="font-semibold">Supply endpoints for the Coingecko form</h3>
        <p className="mt-1 text-sm text-mute">
          Live: each call re-reads Solana, so unlocks and burns show up without anyone touching it. Returns a plain number.
        </p>
        <div className="mt-4 space-y-3">
          <Endpoint label="Circulating supply API" url={circ} />
          <Endpoint label="Total supply API" url={total} />
        </div>
        <p className="mt-3 text-xs text-mute">
          {rec.verification ? "Published with the token creator's signature." : "Not yet verified by the token's owner."}
        </p>
      </div>
    </section>
  );
}

function Endpoint({ label, url }: { label: string; url: string }) {
  return (
    <div className="rounded-2xl border border-line p-3">
      <div className="text-xs text-mute">{label}</div>
      <div className="mt-1 flex items-center gap-2">
        <a href={url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-mono text-sm text-gecko hover:underline">
          {url}
        </a>
        <Copy text={url} label="Copy" />
      </div>
    </div>
  );
}

function Holders({ rec, onChange }: { rec: TokenRecord; onChange: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const excluded = new Set(rec.excluded.map((x) => x.address));
  const toggle = async (h: Holder) => {
    setBusy(h.address);
    setMsg("");
    try {
      const line = excluded.has(h.address) ? `Include: ${h.address}` : `Exclude: ${h.address} | ${h.cls === "creator" ? "Team / creator wallet" : "Treasury or team wallet"}`;
      const s = await signAction("update supply wallets", rec.mint, [line]);
      const res = await fetch("/api/exclude", { method: "POST", body: JSON.stringify(s) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setMsg("Saved. Run the agent again to refresh the numbers; the live endpoint already uses the change.");
      onChange();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const holders = rec.report.holders;
  return (
    <section className="glass p-6">
      <h2 className="text-lg font-semibold">Who holds the supply</h2>
      <p className="mt-1 text-sm text-mute">
        Top {holders.length} holders from Coingecko, each labelled by the agent from Solana account data. Wallets marked
        &quot;confirm&quot; need the verified founder to say whether they are team or treasury.
      </p>
      {msg && <p className="mt-3 text-sm text-warn">{msg}</p>}
      {holders.length === 0 ? (
        <p className="mt-4 text-sm text-mute">No holder data yet.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs text-mute">
              <tr>
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Wallet</th>
                <th className="py-2 pr-2">What it is</th>
                <th className="py-2 pr-2 text-right">Share</th>
                <th className="py-2 pr-2">Counts as</th>
                <th className="py-2 pr-2">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {holders.map((h) => (
                <tr key={h.address} className="border-t border-line align-top">
                  <td className="py-2.5 pr-2 text-mute">{h.rank}</td>
                  <td className="py-2.5 pr-2 font-mono">{short(h.address)}</td>
                  <td className="py-2.5 pr-2">
                    <span className={`chip ${CLS_COLOR[h.cls]}`}>{h.clsLabel}</span>
                  </td>
                  <td className="py-2.5 pr-2 text-right font-mono">{n(h.pct)}%</td>
                  <td className="py-2.5 pr-2">
                    {h.circulating === true ? (
                      <span className="text-gecko">Circulating</span>
                    ) : h.circulating === false ? (
                      <span className="text-warn">Excluded</span>
                    ) : (
                      <span className="text-warn">Confirm</span>
                    )}
                    {rec.verification && (h.circulating === "ask" || excluded.has(h.address)) && (
                      <button
                        className="ml-2 text-xs text-mute underline hover:text-white"
                        onClick={() => toggle(h)}
                        disabled={busy === h.address}
                      >
                        {busy === h.address ? "Signing…" : excluded.has(h.address) ? "Count it again" : "Mark as team/treasury"}
                      </button>
                    )}
                  </td>
                  <td className="py-2.5 pr-2 text-xs text-mute">
                    {h.evidence.map((e, i) => (
                      <div key={i}>
                        {e.url ? (
                          <a href={e.url} target="_blank" rel="noreferrer" className="hover:text-white hover:underline">
                            {e.text} ↗
                          </a>
                        ) : (
                          e.text
                        )}
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-4">
        <Attribution compact />
      </div>
    </section>
  );
}

function Application({ rec }: { rec: TokenRecord }) {
  const r = rec.report;
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const uncirculated = [
    ...r.holders.filter((h) => h.cls === "lock").map((h) => `${h.address} (${h.clsLabel})`),
    ...rec.excluded.map((x) => `${x.address} (${x.reason})`),
  ];
  const burn = r.holders.filter((h) => h.cls === "burn").map((h) => h.address);
  const fields: [string, string][] = [
    ["Coin / token name", r.token.name],
    ["Ticker", r.token.symbol],
    ["Blockchain", "Solana"],
    ["Contract address", r.token.mint],
    ["Decimals", String(r.token.decimals)],
    ["Max supply", r.chain.mintAuthority ? "Not fixed: mint authority is still live" : n(r.chain.supply, 9)],
    ["Total supply", n(r.supply.total, 9)],
    ["Circulating supply", n(r.supply.circulating, 9)],
    ["Circulating supply API", `${origin}/api/supply/${r.token.mint}/circulating`],
    ["Total supply API", `${origin}/api/supply/${r.token.mint}/total`],
    ["Burn wallet addresses", burn.join("\n") || "None"],
    ["Locked / vested / treasury wallet addresses", uncirculated.join("\n") || "None"],
    ["Explorer", `https://solscan.io/token/${r.token.mint}`],
    ["Trading pools", r.market.pools.slice(0, 3).map((p) => `https://www.geckoterminal.com/solana/pools/${p.address}`).join("\n") || "None yet"],
    ["Website", r.info.websites.join("\n") || "[Founder: add website]"],
    ["X (Twitter)", r.info.twitter ? `https://x.com/${r.info.twitter}` : "[Founder: add X account]"],
    ["Telegram", r.info.telegram ? `https://t.me/${r.info.telegram}` : "[Optional]"],
  ];
  return (
    <section className="glass p-6">
      <h2 className="text-lg font-semibold">Listing pack</h2>
      <p className="mt-1 text-sm text-mute">
        Answers for Coingecko&apos;s New Coin Listing form and Token Supply form, filled from the data above. The founder
        reviews, edits and submits on Coingecko. Tally never submits for you.
      </p>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {fields.map(([k, v]) => (
          <div key={k} className="rounded-2xl border border-line p-3">
            <div className="flex items-center justify-between gap-2 text-xs text-mute">
              {k} <Copy text={v} label="Copy" />
            </div>
            <div className="mt-1 whitespace-pre-wrap break-all font-mono text-sm">{v}</div>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-2xl border border-line p-4">
        <div className="flex items-center justify-between gap-2 text-xs text-mute">
          Project description (third person, 400+ characters, as Coingecko asks) <Copy text={r.ai?.description ?? ""} label="Copy" />
        </div>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">
          {r.ai?.description || "No AI draft for this run. Run the agent again."}
        </p>
        {r.ai?.description && <p className="mt-2 text-xs text-mute">{r.ai.description.length} characters · AI draft from Coingecko token info. Check every line.</p>}
      </div>
    </section>
  );
}

function Watch({ rec, onChange }: { rec: TokenRecord; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    await fetch(`/api/watch/${rec.mint}`, { method: "POST" }).catch(() => null);
    await onChange();
    setBusy(false);
  };
  return (
    <section className="glass p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Supply watch</h2>
          <p className="mt-1 text-sm text-mute">
            Runs every day on its own. Last check: {rec.watch.lastCheckedAt ? new Date(rec.watch.lastCheckedAt).toLocaleString() : "never"}.
          </p>
        </div>
        <button className="btn btn-ghost" onClick={check} disabled={busy}>
          {busy ? "Checking…" : "Check now"}
        </button>
      </div>
      <ol className="mt-4 space-y-3">
        {rec.watch.events.length === 0 && <li className="text-sm text-mute">No events yet.</li>}
        {rec.watch.events.map((e, i) => (
          <WatchRow key={i} e={e} />
        ))}
      </ol>
    </section>
  );
}

function WatchRow({ e }: { e: WatchEvent }) {
  const col = e.kind === "cg_drift" || e.kind === "error" ? "text-bad" : e.kind === "supply_change" ? "text-warn" : "text-gecko";
  return (
    <li className="slot-in rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`font-semibold ${col}`}>{e.title}</span>
        <span className="text-xs text-mute">{new Date(e.at).toLocaleString()}</span>
      </div>
      <p className="mt-1 text-sm text-mute">{e.detail}</p>
      {e.draft && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm text-gecko">Draft supply update request</summary>
          <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-black/30 p-3 font-mono text-xs">{e.draft}</pre>
          <Copy text={e.draft} label="Copy draft" />
        </details>
      )}
    </li>
  );
}

function Sources({ rec }: { rec: TokenRecord }) {
  return (
    <section className="glass p-6">
      <h2 className="text-lg font-semibold">Where every number came from</h2>
      <ul className="mt-3 space-y-1 font-mono text-xs text-mute">
        {rec.report.sources.map((s, i) => (
          <li key={i} className="break-all">
            {new Date(s.fetchedAt).toLocaleTimeString()} · {s.label} · GET {s.url.replace("https://pro-api.coingecko.com/api/v3", "")}
          </li>
        ))}
        <li>Solana mainnet RPC · getAccountInfo, getMultipleAccounts, getTokenAccountsByOwner, getSignaturesForAddress, getTransaction</li>
      </ul>
      <div className="mt-4 flex flex-wrap gap-4 text-sm">
        <a className="text-gecko hover:underline" href={`https://www.geckoterminal.com/solana/tokens/${rec.mint}`} target="_blank" rel="noreferrer">
          Token on GeckoTerminal ↗
        </a>
        <a className="text-gecko hover:underline" href={`https://solscan.io/token/${rec.mint}`} target="_blank" rel="noreferrer">
          Token on Solscan ↗
        </a>
        {rec.report.market.coingeckoId && (
          <a className="text-gecko hover:underline" href={`https://www.coingecko.com/en/coins/${rec.report.market.coingeckoId}`} target="_blank" rel="noreferrer">
            Coingecko page ↗
          </a>
        )}
      </div>
      <div className="mt-4">
        <Attribution />
      </div>
    </section>
  );
}

// ---- small bits -------------------------------------------------------------

function Copy({ text, label, mono }: { text: string; label: string; mono?: boolean }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard.writeText(text).then(() => {
          setOk(true);
          setTimeout(() => setOk(false), 1200);
        });
      }}
      className={`chip flex-none hover:border-gecko/50 ${mono ? "font-mono" : ""}`}
    >
      {ok ? "Copied" : label}
    </button>
  );
}

function StatusDot({ s }: { s: "pass" | "warn" | "fail" }) {
  if (s === "pass") return <Tick />;
  return <span className={`inline-block h-2.5 w-2.5 flex-none rounded-full ${s === "warn" ? "bg-warn" : "bg-bad"}`} />;
}

function Tick() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" className="draw-check flex-none" aria-hidden>
      <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="#4BCC00" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Spinner() {
  return <span className="inline-block h-4 w-4 flex-none animate-spin rounded-full border-2 border-gecko/30 border-t-gecko" />;
}
