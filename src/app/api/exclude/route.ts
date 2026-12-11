import { freshEnough, parseSigned, verifySig } from "@/lib/sig";
import { isValidAddress } from "@/lib/solana";
import { loadToken, saveToken } from "@/lib/store";

// A verified founder marks wallets as uncirculated (team, treasury, foundation)
// or circulating again. Each change is signed by the verified wallet.
// Message extra lines: "Exclude: <address> | <reason>" or "Include: <address>"
export async function POST(req: Request) {
  const { message, signature } = (await req.json().catch(() => ({}))) as { message?: string; signature?: string };
  if (!message || !signature) return Response.json({ error: "Missing signature" }, { status: 400 });
  const p = parseSigned(message);
  if (p.action !== "update supply wallets" || !p.token || !p.wallet)
    return Response.json({ error: "Unexpected message" }, { status: 400 });
  if (!freshEnough(p.issued)) return Response.json({ error: "Signature expired" }, { status: 400 });
  if (!verifySig(message, signature, p.wallet)) return Response.json({ error: "Bad signature" }, { status: 400 });
  const rec = await loadToken(p.token);
  if (!rec) return Response.json({ error: "not_found" }, { status: 404 });
  if (rec.verification?.wallet !== p.wallet)
    return Response.json({ error: "Only the verified owner wallet can change supply wallets" }, { status: 403 });

  const now = new Date().toISOString();
  for (const l of p.lines) {
    const ex = l.match(/^Exclude: (\S+) \| (.+)$/);
    const inc = l.match(/^Include: (\S+)$/);
    if (ex && isValidAddress(ex[1])) {
      rec.excluded = rec.excluded.filter((x) => x.address !== ex[1]);
      rec.excluded.push({ address: ex[1], reason: ex[2].slice(0, 80), at: now });
    } else if (inc) rec.excluded = rec.excluded.filter((x) => x.address !== inc[1]);
  }
  rec.watch.events.unshift({
    at: now,
    kind: "ok",
    title: "Founder updated uncirculated wallets",
    detail: `${rec.excluded.length} wallet(s) now excluded from circulating supply. Re-run the agent to refresh the report.`,
  });
  await saveToken(rec);
  return Response.json({ ok: true, excluded: rec.excluded });
}
