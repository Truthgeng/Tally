import type { Source } from "./coingecko";
import type { Unlock } from "./unlocks";

export type Evidence = { text: string; url?: string };

export type HolderClass =
  | "curve"
  | "pool"
  | "lock"
  | "burn"
  | "multisig"
  | "creator"
  | "possible_team"
  | "holder"
  | "program";

export type Holder = {
  rank: number;
  address: string;
  amount: number;
  pct: number;
  valueUsd: number | null;
  cgLabel: string | null;
  cls: HolderClass;
  clsLabel: string;
  // true = counts as circulating, false = excluded, "ask" = founder must confirm
  circulating: boolean | "ask";
  evidence: Evidence[];
  agent?: { verdict: string; confidence: string; reason: string; evidence: string[] };
};

export type Check = {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
  weight: number;
  source?: string;
};

export type Pool = {
  address: string;
  name: string;
  dex: string;
  reserveUsd: number;
  volume24h: number;
  createdAt: string | null;
};

export type Report = {
  runAt: string;
  steps: string[];
  sources: Source[];
  token: { mint: string; name: string; symbol: string; image: string | null; decimals: number };
  market: {
    priceUsd: number | null;
    fdvUsd: number | null;
    marketCapUsd: number | null;
    reserveUsd: number | null;
    volume24h: number | null;
    coingeckoId: string | null;
    onCurve: boolean;
    graduationPct: number | null;
    pools: Pool[];
    cgCirculating: number | null;
    cgTotal: number | null;
  };
  info: {
    websites: string[];
    twitter: string | null;
    telegram: string | null;
    discord: string | null;
    description: string | null;
    gtScore: number | null;
    holdersCount: number | null;
    top10Pct: number | null;
    honeypot: string | boolean | null;
    developerAddress: string | null;
    developerHoldingPct: number | null;
    categories: string[];
  };
  chain: {
    supply: number;
    decimals: number;
    program: string;
    mintAuthority: string | null;
    freezeAuthority: string | null;
    launchSigner: { wallet: string; sig: string } | null;
  };
  holders: Holder[];
  supply: {
    total: number;
    burned: number;
    locked: number;
    confirmedExcluded: number;
    pendingReview: number;
    circulating: number;
    circulatingIfConfirmed: number;
  };
  checks: Check[];
  score: number;
  verdict: "ready" | "almost" | "not_ready" | "listed";
  owners: { wallet: string; why: string; url: string }[];
  ai: { memo: string; description: string } | null;
  unlocks?: Unlock[];
  investigation?: { model: string | null; toolCalls: number; findings: number; summary: string } | null;
};

export type WatchEvent = {
  at: string;
  kind: "baseline" | "supply_change" | "cg_drift" | "ok" | "error" | "listed" | "unlock_soon";
  title: string;
  detail: string;
  draft?: string;
};

export type TokenRecord = {
  mint: string;
  createdAt: string;
  updatedAt: string;
  report: Report;
  verification: null | {
    wallet: string;
    at: string;
    signature: string;
    matchedAs: string;
  };
  excluded: { address: string; reason: string; at: string }[];
  telegram?: { chatId: number; username: string | null; linkedAt: string } | null;
  proofs?: import("./proof").Proof[];
  pendingProof?: { snapshot: string; hash: string; memo: string; circulating: number; total: number; at: string } | null;
  chatFindings?: { address: string; verdict: string; confidence: string; reason: string; evidence: string[]; at: string }[];
  watch: {
    enabled: boolean;
    lastCheckedAt: string | null;
    lastCirculating: number | null;
    events: WatchEvent[];
    alerted?: string[];
  };
};
