# Tally: the listing agent for Solana tokens

Built for **Long Tail** (Coingecko API x Superteam), AI Agents track.

Paste a Solana token's mint address. Tally:

1. **Checks listing readiness** against what Coingecko says it looks for (active trading on a tracked exchange, liquidity, team presence, maturity) plus on-chain safety (mint and freeze authority).
2. **Labels the top holders** from Solana account data: DEX pools, bonding curves, vesting/lock contracts (Streamflow, Jupiter Lock), burn address, multisigs, the creator wallet, and large wallets the founder must confirm.
3. **Calculates circulating supply the Coingecko way**: total = mint supply minus burned; circulating = total minus locked, vested, treasury and foundation wallets. Every step is shown.
4. **Hosts the supply endpoints** Coingecko's listing form asks for (`/api/supply/<mint>/circulating` and `/total`), returning plain numbers read live from Solana.
5. **Proves ownership**: the founder signs a message with the wallet that launched the token (Phantom). No transaction, no cost. Only the verified wallet can mark team/treasury wallets, each change signed.
6. **Writes the listing pack**: form answers plus an AI-drafted, third-person project description grounded only in the data it gathered.
7. **Keeps watching**: a daily job re-reads supply from Solana, logs unlocks and burns, compares with Coingecko's own circulating supply for listed tokens and drafts a supply update request when it drifts more than 2%.
8. **Scouts** Solana tokens that trade with real liquidity but still have no Coingecko listing.

Tally never submits anything to Coingecko. It drafts; the founder decides.

Live app: https://tally-agent-iota.vercel.app · Demo video: _add link_

## How Coingecko API is used

All market and on-chain token data comes from the Coingecko Pro API (Analyst plan):

| Endpoint | Used for |
|---|---|
| `/onchain/networks/solana/tokens/{mint}?include=top_pools` | name, symbol, price, liquidity, volume, `coingecko_coin_id` (listed or not), launchpad bonding-curve status |
| `/onchain/networks/solana/tokens/{mint}/info` | website and socials (team presence check), holder count, mint/freeze authority, honeypot flag, **developer address** (used for ownership verification) |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | the top 20 holders the agent labels |
| `/onchain/networks/solana/tokens/{mint}/pools` | which DEX pools exist, their liquidity, volume and age |
| `/coins/{id}` | Coingecko's own circulating/total supply for listed tokens (drift watch) |
| `/onchain/pools/megafilter` | scout: Solana pools with $30k+ liquidity, $10k+ volume, 1 week+ old, whose base token has no Coingecko listing |

Every report lists each Coingecko call it made and when, so every number can be traced. Data is attributed per Coingecko's attribution guide.

## How Solana is used

- **Mint account** (`getAccountInfo`): supply, decimals, mint and freeze authority, read directly from chain.
- **Holder labelling**: off-curve (program-derived) holder accounts are traced to the program that controls them by reading recent transactions on their token accounts (`getSignaturesForAddress`, `getTransaction`), matched against known program IDs (Meteora DBC/DAMM/DLMM, Raydium, Orca, PumpSwap, Streamflow, Jupiter Lock, Squads).
- **Launch wallet**: walks back to the mint's first transaction and reads its fee payer.
- **Live supply endpoints**: `getTokenAccountsByOwner` balances of lock, burn and excluded wallets on every request.
- **Wallet signatures**: Phantom `signMessage`, verified server-side with ed25519 (tweetnacl), for ownership proof and every founder change.

## AI

The founder memo and the project description are written by Claude Haiku 5.5 through Vercel AI Gateway. The model only receives the facts the agent gathered and is told not to invent numbers, partners or features; where the data doesn't say what the project does, it leaves placeholders for the founder.

## Run it

```bash
npm install
cp .env.example .env.local   # fill COINGECKO_API_KEY, BLOB_READ_WRITE_TOKEN, AI_GATEWAY_API_KEY
npm run dev
```

On Vercel: connect a Blob store (adds `BLOB_READ_WRITE_TOKEN`), add `COINGECKO_API_KEY`, and the daily cron in `vercel.json` runs the watch job. AI Gateway authenticates automatically on Vercel.

## What comes next

Planned, not built yet:

**Next**
- **Alerts in Telegram and X**: the daily watch messages the founder when supply unlocks, burns or drifts, with the draft fix attached.
- **Unlock calendar**: read Streamflow and Jupiter Lock schedules to warn before tokens unlock.
- **Listed-the-moment alert**: Coingecko's `cg.coin.listed` webhook tells the founder the minute the token goes live, then Tally switches into watch mode.

**Later**
- **Every chain Coingecko tracks**: Base, BNB Chain, Ethereum and more through the same on-chain endpoints.
- **Team wallets found by money trail**: follow who funded each big wallet from the deployer to flag hidden team wallets.
- **Signed supply history on Solana**: a daily supply snapshot written on-chain and signed by the founder.
- **For launchpads**: Bags, pump.fun and others could offer Tally to every creator whose token graduates.
- **Ready-for-listing badge**: an embeddable badge with live readiness and owner-verified circulating supply.

## Built during the hackathon

Everything in this repo was written from scratch in December 2026 for Long Tail.

## Screenshots

_add 2 to 4 screenshots_
