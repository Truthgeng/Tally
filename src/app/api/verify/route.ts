import { freshEnough, parseSigned, verifySig } from "@/lib/sig";
import { loadToken, saveToken } from "@/lib/store";

// Ownership check: the founder signs a message with their wallet. If the signer
// is one of the wallets the agent tied to the token (developer, launch payer,
// mint authority), the token is marked verified. Nothing is sent on-chain.
export async function POST(req: Request) {
  const { message, signature } = (await req.json().catch(() => ({}))) as { message?: string; signature?: string };
  if (!message || !signature) return Response.json({ error: "Missing signature" }, { status: 400 });
  const p = parseSigned(message);
  if (p.action !== "verify ownership" || !p.token || !p.wallet)
    return Response.json({ error: "Unexpected message" }, { status: 400 });
  if (!freshEnough(p.issued)) return Response.json({ error: "Signature expired, try again" }, { status: 400 });
  if (!verifySig(message, signature, p.wallet))
    return Response.json({ error: "Signature does not match the wallet" }, { status: 400 });

  const rec = await loadToken(p.token);
  if (!rec) return Response.json({ error: "Run the agent on this token first" }, { status: 404 });
  const match = rec.report.owners.find((o) => o.wallet === p.wallet);
  if (!match)
    return Response.json(
      {
        error: "This wallet is not the token's creator, launch payer or mint authority.",
        expected: rec.report.owners.map((o) => o.wallet),
      },
      { status: 403 },
    );
  rec.verification = { wallet: p.wallet, at: new Date().toISOString(), signature, matchedAs: match.why };
  rec.watch.events.unshift({
    at: rec.verification.at,
    kind: "ok",
    title: "Ownership verified",
    detail: `Signed by ${p.wallet} (${match.why}).`,
  });
  await saveToken(rec);
  return Response.json({ ok: true, verification: rec.verification });
}
