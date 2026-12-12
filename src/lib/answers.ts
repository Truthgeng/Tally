// Answers Tally can give from its own report, without the AI. Used when the AI
// Gateway is unavailable, so the founder always gets a real answer.
import { fmt, verdictText } from "./agent";
import type { TokenRecord } from "./types";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function plainAnswer(rec: TokenRecord, question: string): string {
  const r = rec.report;
  const q = question.toLowerCase();
  const sym = r.token.symbol;
  const failing = r.checks.filter((c) => c.status === "fail").sort((a, b) => b.weight - a.weight);
  const warning = r.checks.filter((c) => c.status === "warn").sort((a, b) => b.weight - a.weight);
  const todo = [...failing, ...warning];
  const s = r.supply;

  if (/fix|first|improve|priority|what should/.test(q)) {
    if (!todo.length) return `Nothing is failing. All ${r.checks.length} checks pass, so the next step is to open your listing pack and submit it on Coingecko yourself.`;
    const top = todo.slice(0, 3).map((c, i) => `${i + 1}. ${c.label}: ${c.detail}`);
    return [`Fix these in this order, biggest effect on your score first:`, ...top, ``, `Then tap Run the agent again and I'll re-score it.`].join("\n");
  }

  if (/circulat|supply|locked|burn|total/.test(q)) {
    const parts = [
      `Total supply is ${fmt(s.total, 0)} ${sym}${s.burned ? ` after ${fmt(s.burned, 0)} burned` : ""}.`,
      `Coingecko counts circulating as total minus locked, vesting, team and treasury wallets.`,
      `Left out right now: ${fmt(s.locked, 0)} locked${s.confirmedExcluded ? ` and ${fmt(s.confirmedExcluded, 0)} in wallets you marked as team or treasury` : ""}.`,
      `So circulating is ${fmt(s.circulating, 0)} ${sym}.`,
    ];
    if (s.pendingReview > 0)
      parts.push(`${fmt(s.pendingReview, 0)} more sits in wallets I asked you about. If they're team or treasury, circulating drops to ${fmt(s.circulatingIfConfirmed, 0)}.`);
    return parts.join(" ");
  }

  if (/ready|apply|list|submit|when/.test(q)) {
    if (r.verdict === "listed") return `${sym} is already on Coingecko. I keep checking that Coingecko's circulating supply matches the chain and alert you if it drifts.`;
    const head = `${verdictText(r.verdict)}: ${r.score}/100.`;
    if (r.verdict === "ready") return `${head} Every blocker is cleared. Open the listing pack, check each field and submit it on Coingecko yourself. Coingecko keeps part of its criteria private, so a pass here is not a promise of a listing.`;
    const blockers = failing.map((c) => c.label.toLowerCase());
    return `${head} ${blockers.length ? `Still failing: ${blockers.join(", ")}.` : `Nothing fails, but ${warning.length} check(s) are weak.`} Ask "what should I fix first?" and I'll put them in order.`;
  }

  if (/owner|verify|wallet|phantom/.test(q)) {
    if (rec.verification) return `You're verified as the owner with ${short(rec.verification.wallet)} (${rec.verification.matchedAs.toLowerCase()}).`;
    if (r.owners.length) return `Sign with one of these wallets to verify: ${r.owners.map((o) => `${short(o.wallet)} (${o.why.toLowerCase()})`).join(", ")}. It's a message, not a transaction, and costs nothing.`;
    return `I couldn't find the wallet that launched this token, so I can't verify ownership yet.`;
  }

  if (/unlock|vest|streamflow/.test(q)) {
    const us = r.unlocks ?? [];
    if (!us.length) return `I found no Streamflow vesting streams for ${sym}.`;
    const next = us.flatMap((u) => u.next).sort((a, b) => a.at - b.at)[0];
    return `${us.length} Streamflow stream(s) still lock ${fmt(us.reduce((a, u) => a + u.lockedNow, 0), 0)} ${sym}.${next ? ` Next unlock: ${fmt(next.amount, 0)} on ${new Date(next.at * 1000).toUTCString().slice(0, 16)}.` : ""}`;
  }

  return `${verdictText(r.verdict)}, ${r.score}/100. Circulating supply is ${fmt(s.circulating, 0)} of ${fmt(s.total, 0)} ${sym}. Ask me what to fix first, how your circulating supply is worked out, or whether you're ready to apply.`;
}
