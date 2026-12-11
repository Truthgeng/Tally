import { runAgent, type AgentEvent } from "@/lib/agent";
import { isValidAddress } from "@/lib/solana";
import { loadToken, saveToken } from "@/lib/store";
import { runWatch } from "@/lib/watch";
import type { TokenRecord } from "@/lib/types";

export const maxDuration = 300;

// Streams the agent's work as newline-delimited JSON events, then saves the report.
export async function POST(req: Request) {
  const { mint } = (await req.json().catch(() => ({}))) as { mint?: string };
  const m = String(mint ?? "").trim();
  if (!isValidAddress(m)) return Response.json({ error: "Paste a valid Solana mint address." }, { status: 400 });
  const appUrl = new URL(req.url).origin;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: object) => controller.enqueue(new TextEncoder().encode(JSON.stringify(o) + "\n"));
      try {
        const prev = await loadToken(m).catch(() => null);
        const report = await runAgent(m, (e: AgentEvent) => send(e), prev);
        const now = new Date().toISOString();
        const rec: TokenRecord = prev
          ? { ...prev, report }
          : {
              mint: m,
              createdAt: now,
              updatedAt: now,
              report,
              verification: null,
              excluded: [],
              watch: { enabled: true, lastCheckedAt: null, lastCirculating: null, events: [] },
            };
        send({ type: "step", text: "Starting the supply watch for this token" });
        try {
          const ev = await runWatch(rec, appUrl);
          for (const e of ev) send({ type: "found", text: e.title });
        } catch (e) {
          send({ type: "warn", text: `Watch check failed: ${(e as Error).message}` });
        }
        await saveToken(rec);
        send({ type: "done" });
      } catch (e) {
        send({ type: "error", text: (e as Error).message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}
