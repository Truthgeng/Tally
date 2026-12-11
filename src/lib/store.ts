import { get, list, put } from "@vercel/blob";
import type { TokenRecord } from "./types";

const path = (mint: string) => `tokens/${mint}.json`;

export async function loadToken(mint: string): Promise<TokenRecord | null> {
  try {
    const r = await get(path(mint), { access: "private", useCache: false });
    if (!r) return null;
    const text = await new Response(r.stream).text();
    return JSON.parse(text) as TokenRecord;
  } catch (e: any) {
    if (String(e?.message ?? e).toLowerCase().includes("not found")) return null;
    throw e;
  }
}

export async function saveToken(rec: TokenRecord) {
  rec.updatedAt = new Date().toISOString();
  await put(path(rec.mint), JSON.stringify(rec), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
}

export async function listTokens(): Promise<string[]> {
  const mints: string[] = [];
  let cursor: string | undefined;
  do {
    const r = await list({ prefix: "tokens/", cursor, limit: 1000 });
    for (const b of r.blobs) {
      const m = b.pathname.replace(/^tokens\//, "").replace(/\.json$/, "");
      if (m) mints.push(m);
    }
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return mints;
}
