import { coingecko } from "@/lib/coingecko";

// Scout: finds Solana tokens that trade with real liquidity, are past their
// first week, and are still NOT listed on Coingecko. These are the projects
// the agent can prepare a listing pack for.
export async function GET() {
  const qs = new URLSearchParams({
    networks: "solana",
    include: "base_token",
    sort: "h24_volume_usd_desc",
    reserve_in_usd_min: "30000",
    reserve_in_usd_max: "5000000",
    fdv_usd_max: "500000000",
    h24_volume_usd_min: "10000",
    pool_created_hour_min: String(24 * 7),
    pool_created_hour_max: String(24 * 120),
    page: "1",
  });
  try {
    const out: any[] = [];
    const seen = new Set<string>();
    for (const page of ["1", "2", "3"]) {
      qs.set("page", page);
      const r = await coingecko.megafilter(qs.toString());
      const tokens = new Map<string, any>();
      for (const inc of r.data?.included ?? []) if (inc.type === "token") tokens.set(inc.id, inc.attributes);
      for (const p of r.data?.data ?? []) {
        const tid = p.relationships?.base_token?.data?.id;
        const tok = tokens.get(tid);
        if (!tok || tok.coingecko_coin_id || seen.has(tok.address)) continue;
        // Skip wrapped assets, tokenized stocks and stablecoins: they aren't projects that list themselves.
        if (/wrapped|securities|xstock|tokenized|bridged|wormhole|\busd|usd\b|stable/i.test(`${tok.name} ${tok.symbol}`)) continue;
        seen.add(tok.address);
        out.push({
          mint: tok.address,
          name: tok.name,
          symbol: tok.symbol,
          image: tok.image_url ?? null,
          pool: p.attributes.address,
          liquidityUsd: Number(p.attributes.reserve_in_usd),
          volume24h: Number(p.attributes.volume_usd?.h24),
          poolCreatedAt: p.attributes.pool_created_at,
        });
      }
      if (out.length >= 12) break;
    }
    return Response.json(
      { candidates: out.slice(0, 12), source: "Coingecko pools megafilter" },
      { headers: { "cache-control": "public, s-maxage=900" } },
    );
  } catch (e) {
    return Response.json({ error: (e as Error).message, candidates: [] }, { status: 502 });
  }
}
