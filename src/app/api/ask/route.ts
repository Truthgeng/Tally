import { plainAnswer } from "@/lib/answers";
import { applyFindings, chatAgent, type Finding } from "@/lib/investigate";
import { loadToken, saveToken } from "@/lib/store";

export const maxDuration = 120;

// "Ask Tally": the chat agent. It answers from the latest report and, when a
// question needs on-chain evidence, investigates wallets with the same tools
// the run-time investigator uses. Streams newline-delimited JSON:
//   {type:"tool", text} while it works, then {type:"answer", text, findings}.
export async function POST(req: Request) {
  const { mint, question, history } = (await req.json().catch(() => ({}))) as {
    mint?: string;
    question?: string;
    history?: { q: string; a: string }[];
  };
  const q = String(question ?? "").slice(0, 500).trim();
  if (!mint || !q) return Response.json({ error: "Ask a question" }, { status: 400 });
  const rec = await loadToken(mint);
  if (!rec) return Response.json({ error: "Run the agent on this token first" }, { status: 404 });
  const r = rec.report;
  const { steps, sources, holders, ...report } = r;
  void steps;
  void holders;
  const facts = {
    report,
    verified: !!rec.verification,
    founderExcludedWallets: rec.excluded,
    watch: { lastCheckedAt: rec.watch.lastCheckedAt, recentEvents: rec.watch.events.slice(0, 5) },
    earlierFindings: r.holders.filter((h) => h.agent).map((h) => ({ address: h.address, pct: h.pct, ...h.agent })),
    dataSources: sources.map((s) => s.label),
  };

  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: object) => controller.enqueue(new TextEncoder().encode(JSON.stringify(o) + "\n"));
      try {
        const { text, findings } = await chatAgent(
          {
            mint: rec.mint,
            decimals: r.token.decimals,
            symbol: r.token.symbol,
            developer: r.info.developerAddress ?? null,
            launch: r.chain.launchSigner?.wallet ?? null,
            pools: r.market.pools,
            holders: r.holders,
          },
          facts,
          q,
          history ?? [],
          (e) => send(e),
        );
        if (findings.length) {
          const fresh = await loadToken(mint);
          if (fresh) {
            applyFindings(fresh.report.holders, findings, new Set(fresh.excluded.map((x) => x.address)));
            fresh.chatFindings = mergeFindings(fresh.chatFindings ?? [], findings);
            await saveToken(fresh);
          }
        }
        send({ type: "answer", text, findings });
      } catch (e) {
        console.error("ask: AI failed:", (e as Error).message);
        send({ type: "answer", text: plainAnswer(rec, q), findings: [], source: "report" });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}

function mergeFindings(old: NonNullable<import("@/lib/types").TokenRecord["chatFindings"]>, add: Finding[]) {
  const at = new Date().toISOString();
  const map = new Map(old.map((f) => [f.address, f]));
  for (const f of add) map.set(f.address, { ...f, at });
  return [...map.values()].slice(-30);
}
