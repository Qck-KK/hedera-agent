# hedera-agent — a volatility-aware DCA agent on Hedera

Submission for **ETHGlobal Agentic Markets** (Dec 2026), Hedera track **"Smartest DeFi Agent"**.

The agent accumulates HBAR with USDC on **SaucerSwap V2 (Hedera testnet)**. Every cycle it reads live market
data, lets one LLM analyse it and a second, stronger LLM decide how much to buy, checks that decision against
hard limits in code, executes the swap, and writes the full record to an **HCS topic** as a public audit trail.

## Architecture

```
 Binance HBARUSDT ─┐                         ┌─ risk guard (code) ── executor (code) ── SaucerSwap V2 SwapRouter
 Mirror node      ─┼─> snapshot ─> ANALYST ─> DECIDER ─┤
                   │   (code)      LLM + 2      LLM, no   └─ audit (code) ── HCS topic 0.0.11703724
                   │               read-only    tools, JSON
                   │               tools        output
```

| Role | Who | Can do |
|---|---|---|
| Analyst | fast model (Groq `gpt-oss-20b` → `gpt-oss-120b` → Gemini) | 2 **read-only** tools: price history, volume profile. Writes a short JSON brief. |
| Decider | strongest available model (ModelScope `DeepSeek-V4-Pro-0813` → `GLM-5.2` → Gemini → Groq) | **No tools.** Returns one JSON decision: `{action, amount_usdc, confidence, reasoning}`. |
| Risk guard | deterministic code | per-trade cap, daily cap, min confidence, cooldown, wallet balance |
| Executor | deterministic code | QuoterV2 quote → `amountOutMinimum` with max slippage → `multicall(exactInput, unwrapWHBAR)` |
| Auditor | deterministic code | every cycle (inputs, models used, decision, risk verdict, tx) → HCS |

### How the agent decides
The decider runs a DCA policy: buy a base amount each cycle, **size up** (to 2×) when volatility is below its
7-day level after a dip, **size down or hold** when volatility spikes or a sharp move is in progress, and never
chase a pump. It must cite the numbers it used; the reasoning is stored on-chain with each decision.

### Design choices
- **Multi-model routing with fallback.** Each role has its own chain of OpenAI-compatible providers. On 429/5xx
  or invalid JSON the router moves to the next model, so a cycle still completes when a free tier is exhausted.
- **The decider has no tools.** It only emits JSON, validated with zod. This keeps it cheap (~1 call per cycle),
  model-agnostic, replayable on historical data, and safe: it cannot move funds.
- **Addresses live in code, not in prompts.** Token IDs, pool and router are hard-coded in `src/config.ts`.
  While building we found testnet tokens whose *names* contain prompt-injection text (e.g. telling an AI to call a
  swap tool, or claiming the USDC token is deprecated). An agent that picks tokens from API text would be exposed.
- **Guardrails are code.** The LLM proposes; `src/risk.ts` clips or rejects. Slippage is bounded by a fresh quote.
- **Private keys never reach a model.** Only the executor signs.

## Run it
```bash
npm install
cp .env.example .env        # Hedera testnet account + LLM keys
npm run smoke               # balance, create HCS topic, first message -> put AUDIT_TOPIC_ID in .env
npm run fund -- 200         # associate USDC and swap 200 HBAR -> USDC as the DCA budget
npm run cycle               # one cycle, DRY_RUN=true quotes only
DRY_RUN=false npm run cycle             # live: executes the swap on testnet
DRY_RUN=false npm run cycle -- --loop 15   # every 15 minutes
```

## On-chain evidence (testnet)
- Agent account: `0.0.11660132`
- Decision log (HCS topic): https://hashscan.io/testnet/topic/0.0.11703724
- **Agent-decided buy** (decider: DeepSeek-V4-Pro, sized down to 0.5x base because 24h volatility 1.74 > 7d 1.41
  after a +15.8% day; risk guard approved 1 USDC; swapped USDC -> HBAR on SaucerSwap V2):
  https://hashscan.io/testnet/transaction/0.0.11660132@1796572826.788613011
  - its audit record: https://hashscan.io/testnet/transaction/0.0.11660132@1796572829.136837201
- **Risk guard rejecting a decision** (decider wanted to buy 1 USDC again 3 min later; blocked by cooldown):
  https://hashscan.io/testnet/transaction/0.0.11660132@1796572985.077569513
- Funding swaps (HBAR -> USDC, HBAR -> SAUCE):
  https://hashscan.io/testnet/transaction/0.0.11660132@1796572775.579790153 ,
  https://hashscan.io/testnet/transaction/0.0.11660132@1796572438.387684785

Note: ECDSA accounts must be paid at their EVM alias address; the long-zero address made the HTS transfer inside the
pool fail with `INVALID_ALIAS_KEY` (fixed in `src/saucerswap.ts`).

## Code map
```
src/config.ts         addresses, pair, risk limits
src/data.ts           Binance candles, realised volatility, wallet via mirror node
src/llm/router.ts     multi-provider router with fallback + JSON extraction
src/roles/analyst.ts  analyst + its 2 read-only tools
src/roles/decider.ts  decider prompt + zod schema
src/risk.ts           deterministic risk guard
src/saucerswap.ts     QuoterV2 quote, association, allowance, exactInput swaps
src/execute.ts        executor (dry run = quote only)
src/audit.ts          HCS audit log
src/cycle.ts          one cycle / loop
src/fund.ts           one-off: associate USDC, fund the DCA budget
src/smoke.ts          connectivity check + creates the HCS topic
src/agent.ts          Hedera Agent Kit + LangChain chat agent (exploration)
```

## Disclosure
A first prototype was written on 2 Dec 2026, the day before kickoff: Hedera connectivity, the HCS topic
(created that day), the multi-model router, the analyst/decider roles, the risk guard and the audit log, running
in dry-run mode only. During the hackathon I added the SaucerSwap V2 integration (QuoterV2 quotes, USDC
association and allowance, exact-input swaps with slippage protection), the funding flow, the revised DCA
policy, and the live testnet runs. AI coding assistants were used.
