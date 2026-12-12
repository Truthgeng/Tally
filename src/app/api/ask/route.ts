import { generateText } from "ai";
import { plainAnswer } from "@/lib/answers";
import { loadToken } from "@/lib/store";

// "Ask Tally": answers the founder's questions about their token, using only
// the facts in the agent's latest report for that token.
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
  const { steps, sources, ...report } = rec.report;
  void steps;
  const facts = {
    report: { ...report, holders: report.holders.slice(0, 15) },
    verified: !!rec.verification,
    founderExcludedWallets: rec.excluded,
    watch: { lastCheckedAt: rec.watch.lastCheckedAt, recentEvents: rec.watch.events.slice(0, 5) },
    dataSources: sources.map((s) => s.label),
  };
  try {
    const { text } = await generateText({
      model: "anthropic/claude-haiku-5.5",
      instructions: [
        "You are Tally, an agent that prepares Solana tokens for a Coingecko listing. You are talking to the token's founder.",
        "Answer using ONLY the facts JSON. Never invent numbers, rules or features. If the facts don't cover it, say so plainly.",
        "Coingecko keeps its full listing criteria private; never promise a listing.",
        "Under 90 words. Plain, friendly, direct. No em dashes. No markdown headings; short lists are fine.",
        "End with one concrete next step when it helps.",
      ].join("\n"),
      messages: [
        { role: "user", content: `Facts:\n${JSON.stringify(facts)}` },
        ...(history ?? []).slice(-4).flatMap((h) => [
          { role: "user" as const, content: h.q },
          { role: "assistant" as const, content: h.a },
        ]),
        { role: "user", content: q },
      ],
      maxRetries: 1,
    });
    return Response.json({ answer: text.replace(/—/g, ",").trim() });
  } catch (e) {
    // AI unavailable: answer from the report itself.
    console.error("ask: AI gateway failed:", (e as Error).message);
    return Response.json({ answer: plainAnswer(rec, q), source: "report", aiError: (e as Error).message.slice(0, 200) });
  }
}
