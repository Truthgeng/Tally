# Tally: the listing agent for Solana tokens

Built for **Long Tail** (Coingecko API x Superteam), AI Agents track.

Paste a Solana token's mint address. Tally:

1. **Checks listing readiness** against what Coingecko says it looks for (active trading on a tracked exchange, liquidity, team presence, maturity) plus on-chain safety (mint and freeze authority).
2. **Labels the top holders** from Solana account data: DEX pools, bonding curves, vesting/lock contracts (Streamflow, Jupiter Lock), burn address, multisigs, the creator wallet, and large wallets the founder must confirm.
3. **Investigates the wallets it can't label** (the agent loop, see below): an AI model with on-chain tools decides which wallets to look into, follows the money, and records a finding with evidence for each one.
4. **Calculates circulating supply the Coingecko way**: total = mint supply minus burned; circulating = total minus locked, vested, treasury and foundation wallets. Every step is shown.
5. **Hosts the supply endpoints** Coingecko's listing form asks for (`/api/supply/<mint>/circulating` and `/total`), returning plain numbers read live from Solana.
6. **Proves ownership**: the founder signs a message with the wallet that launched the token (Phantom). No transaction, no cost. Only the verified wallet can mark team/treasury wallets, each change signed.
7. **Writes the listing pack**: form answers plus an AI-drafted, third-person project description grounded only in the data it gathered.
8. **Keeps watching**: about every 15 minutes it re-reads supply from Solana, logs unlocks and burns, compares with Coingecko's own circulating supply for listed tokens and drafts a supply update request when it drifts more than 2%.
9. **Unlock calendar**: reads the token's Streamflow vesting streams on Solana (official `@streamflow/stream` SDK), shows what unlocks next and warns 48 hours before each unlock.
10. **Listed-the-moment alert**: for unlisted tokens, every check asks Coingecko's token endpoint for a `coingecko_coin_id`. The first time one appears, the founder hears about it and the watch switches to supply comparison.
11. **Telegram alerts**: the verified owner signs one message, opens a one-time link to the bot and taps Start. Supply moves, near unlocks, the listing and supply drift arrive in that chat. `/status` and `/stop` work in the bot.
12. **Scouts** Solana tokens that trade with real liquidity but still have no Coingecko listing.

Tally never submits anything to Coingecko. It drafts; the founder decides.

Live app: https://tally-agent-iota.vercel.app · Demo video: https://x.com/heistruthX/status/2131615026192454131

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
- **Supply proof on Solana mainnet**: the verified owner signs a transaction (Phantom `signAndSendTransaction`) with an SPL Memo instruction carrying the SHA-256 of Tally's canonical supply snapshot (circulating, total, burned, locked, excluded wallets, owner). The server reads the transaction back from mainnet and accepts it only if it succeeded, the verified wallet paid for and signed it, and the memo matches. `/api/proof/<mint>` publishes every snapshot with its hash and Solscan link, so anyone can recompute `sha256(snapshot)` and compare it with the memo on-chain. The supply endpoint's JSON (`?format=json`) includes the latest proof.

## The agent loop

Most of Tally's checks are deterministic code, on purpose: scores and supply maths should be numbers anyone can verify. The judgement call, *who really holds this supply*, is handed to an AI agent.

After the rules label what they can, every wallet still marked uncertain (plus any unlabelled holder of 2% or more) goes to the investigator (`src/lib/investigate.ts`). It runs a tool-calling loop (Vercel AI SDK `generateText` with tools, up to 16 steps, 30 tool calls and 2 minutes) with these tools:

| Tool | What it reads |
| --- | --- |
| `inspect_account` | Owner program, wallet or program account, SOL, how much of the token it holds |
| `token_history` | The wallet's and its token accounts' recent transfers of this token: amounts, counterparties, which DEX or lock program was involved |
| `funding_source` | Who sent the wallet its first SOL, and who created its token account and sent the first tokens |
| `other_holdings` | How many other tokens it holds (traders hold many, team wallets few) |
| `funded_wallets` | Who the wallet sent SOL or the token to, marking top holders: maps a cluster |
| `record_finding` | Its conclusion: verdict, confidence, a plain reason and the evidence |

The model picks the wallets, the tools and the order, and decides when it has enough evidence. Rules it must follow: every claim comes from a tool result; a failed lookup is missing data, not evidence; "team" or "treasury" needs a positive link (funded by or given tokens by the deployer, the launch wallet or another top holder, or several top holders sharing one funder).

Findings are applied carefully. Proven facts (pool, lock, exchange, ordinary holder with high confidence) change the label. A team or treasury call stays a question for the founder, now shown with the agent's reasoning. Every tool call streams into the chat as it happens.

### Ask it to investigate

Ask Tally (the chat box on every token page) runs the same tool kit, plus `funded_wallets` (who a wallet sent SOL or tokens to), on any wallet the founder names. Paste a wallet, or ask things like *"Follow the wallet that funded my top holders. Who else did it fund?"*. The lookups stream into the reply, each conclusion becomes a card with its evidence, and a team or treasury card has a button to leave that wallet out of circulating supply (signed by the verified owner).

Example from a live run on Pino (`6d9fD5…pump`): the agent found four top holders all first funded by the same wallet, flagged the three that never traded as likely team (about 6.9% of supply), and called the fourth an ordinary holder because it buys through PumpSwap and Meteora. Asked in chat to follow that funder, it mapped who else the funder paid (seven fresh wallets that day), found no link to the developer wallet and recorded the funder as unclear rather than guessing.

## AI models

All AI calls go through Vercel AI Gateway (`src/lib/ai.ts`), which tries Claude Haiku 5.5 first and falls back to models covered by the gateway's free monthly credit. The memo and the project description get only the facts the agent gathered and are told not to invent numbers, partners or features. If no model is available, Ask Tally still answers the common questions straight from the report (`src/lib/answers.ts`).

## Run it

```bash
npm install
# create .env.local with the variables below
npm run dev
```

| Variable | Needed | What it is |
| --- | --- | --- |
| `COINGECKO_API_KEY` | Yes | Coingecko Pro (Analyst) key |
| `BLOB_READ_WRITE_TOKEN` | Yes | Vercel Blob store for reports, proofs and watch state |
| `AI_GATEWAY_API_KEY` | Locally | Vercel AI Gateway key. Not needed on Vercel, where it signs in automatically |
| `SOLANA_RPC_URL` | Recommended | A dedicated mainnet RPC (a free Helius key works). The public RPC rate-limits the investigator's lookups |
| `TELEGRAM_BOT_TOKEN` | For alerts | Bot token from @BotFather |
| `CRON_SECRET` | Optional | Lets the Vercel cron call the watch without the 10-minute limit |
| `APP_URL` | Optional | Public site URL for Telegram links and the watch. Defaults to the request's origin |
| `AI_MODEL` | Optional | Forces one model instead of the fallback list |

On Vercel: connect a Blob store (adds `BLOB_READ_WRITE_TOKEN`), add `COINGECKO_API_KEY` and `TELEGRAM_BOT_TOKEN` (from @BotFather). AI Gateway authenticates automatically on Vercel. The bot's webhook is set the first time an owner links Telegram.

Scheduling: Vercel's Hobby plan runs crons once a day, so `.github/workflows/watch.yml` pings `/api/cron/watch` every 15 minutes from GitHub Actions. The app still runs on Vercel; GitHub only sends the request. Unauthenticated calls run at most once per 10 minutes. Set the repo variable `TALLY_URL` if you deploy somewhere else.

## What comes next

Planned, not built yet:

**Next**
- **Alerts on X**: the Telegram alerts, also sent as an X DM.
- **More lock programs**: Jupiter Lock and Meteora vesting in the unlock calendar, next to Streamflow.
- **Weekly founder digest**: one Telegram message a week with score, holders, liquidity and the top fix.

**Later**
- **Every chain Coingecko tracks**: Base, BNB Chain, Ethereum and more through the same on-chain endpoints.
- **For launchpads**: Bags, pump.fun and others could offer Tally to every creator whose token graduates.
- **Ready-for-listing badge**: an embeddable badge with live readiness and owner-verified circulating supply.

## Built during the hackathon

Everything in this repo was written from scratch in December 2026 for Long Tail.

## Screenshots

| | |
| --- | --- |
| ![Readiness report for PTP](docs/report.jpg) Readiness report: score, verdict and fixes | ![Wallet signature](docs/wallet-sign.jpg) Ownership check: the founder signs a message, no transaction |
| ![Agent lookups](docs/agent-lookups.jpg) Asked "is this token bundled?", the agent runs its own on-chain lookups | ![Finding card](docs/finding.jpg) Finding with evidence and a button to leave the wallet out of supply |
