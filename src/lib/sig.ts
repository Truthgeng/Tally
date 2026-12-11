// Wallet signature checks for ownership verification and founder actions.
import nacl from "tweetnacl";
import bs58 from "bs58";

export function verifySig(message: string, signatureB58: string, wallet: string): boolean {
  try {
    return nacl.sign.detached.verify(
      new TextEncoder().encode(message),
      bs58.decode(signatureB58),
      bs58.decode(wallet),
    );
  } catch {
    return false;
  }
}

// Messages look like:
//   Tally: <action>\nToken: <mint>\nWallet: <wallet>\nIssued: <iso>\n[extra lines]
export function parseSigned(message: string) {
  const lines = message.split("\n");
  const get = (k: string) => lines.find((l) => l.startsWith(`${k}: `))?.slice(k.length + 2) ?? null;
  return {
    action: lines[0]?.startsWith("Tally: ") ? lines[0].slice(7) : null,
    token: get("Token"),
    wallet: get("Wallet"),
    issued: get("Issued"),
    lines,
  };
}

export function freshEnough(iso: string | null, minutes = 10) {
  if (!iso) return false;
  const t = Date.parse(iso);
  return Number.isFinite(t) && Math.abs(Date.now() - t) < minutes * 60_000;
}
