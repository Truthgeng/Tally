// Coingecko Pro API client. Every call returns the data plus a "source" record
// (public URL without the key + fetch time) so each number in a report can be
// traced back to the call it came from.

const BASE = "https://pro-api.coingecko.com/api/v3";

export type Source = { label: string; url: string; fetchedAt: string };

export class CoingeckoError extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}

async function cg<T = any>(path: string, label: string): Promise<{ data: T; source: Source }> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new CoingeckoError(500, "COINGECKO_API_KEY is not set");
  const url = `${BASE}${path}`;
  const res = await fetch(url, {
    headers: { "x-cg-pro-api-key": key, accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new CoingeckoError(res.status, `Coingecko ${res.status} on ${path}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as T;
  return { data, source: { label, url, fetchedAt: new Date().toISOString() } };
}

const net = "solana";

export const coingecko = {
  token: (mint: string) =>
    cg(`/onchain/networks/${net}/tokens/${mint}?include=top_pools`, "Onchain token data"),
  tokenInfo: (mint: string) => cg(`/onchain/networks/${net}/tokens/${mint}/info`, "Onchain token info"),
  topHolders: (mint: string, n = 20) =>
    cg(`/onchain/networks/${net}/tokens/${mint}/top_holders?holders=${n}`, "Onchain top holders"),
  pools: (mint: string) => cg(`/onchain/networks/${net}/tokens/${mint}/pools?include=dex`, "Pools by token"),
  coin: (id: string) =>
    cg(
      `/coins/${encodeURIComponent(id)}?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false`,
      "Coin data",
    ),
  megafilter: (qs: string) => cg(`/onchain/pools/megafilter?${qs}`, "Pools megafilter"),
};

// Public link a judge or founder can open to see the same data on GeckoTerminal/Coingecko.
export const gtTokenUrl = (mint: string) => `https://www.geckoterminal.com/solana/tokens/${mint}`;
export const gtPoolUrl = (pool: string) => `https://www.geckoterminal.com/solana/pools/${pool}`;
export const cgCoinUrl = (id: string) => `https://www.coingecko.com/en/coins/${id}`;
