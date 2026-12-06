// Decider: the strongest model in the chain, NO tools. It sees a prepared
// context and returns one JSON decision. Code validates it with zod.
import { chat, extractJson, parseChain, type CallLog } from '../llm/router.js';
import { z } from 'zod';

export const Decision = z.object({
  action: z.enum(['buy', 'hold']),
  amount_usdc: z.number().min(0),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().max(800),
});
export type Decision = z.infer<typeof Decision>;

const SYSTEM = `You run a volatility-aware DCA strategy that accumulates HBAR with USDC.
Each cycle the default is to BUY the base amount of {BASE} USDC. Adjust the size, do not skip by default:
- volatility calm (below its 7d level) and price dipped over 24h -> buy more, up to 2x base
- normal conditions -> buy the base amount
- volatility spiking well above its 7d level, or a sharp drop still in progress -> buy less (0.5x) or hold
- never chase a sharp pump: after a strong 1h rally, buy less
Hard limits enforced by code (you cannot override them): max {MAX_TRADE} USDC per trade, max {MAX_DAILY} USDC per day, and the wallet's USDC balance.
Reply with ONLY this JSON:
{"action":"buy|hold","amount_usdc":number,"confidence":0..1,"reasoning":"2-4 sentences citing the numbers"}`;

export async function runDecider(ctx: {
  snapshot: unknown;
  brief: unknown;
  wallet: unknown;
  spentTodayUsdc: number;
  limits: { maxTradeUsdc: number; maxDailyUsdc: number };
}): Promise<{ decision: Decision; model: string; log: CallLog[] }> {
  const chain = parseChain(
    process.env.DECIDER_CHAIN,
    'modelscope:deepseek-ai/DeepSeek-V4-Pro-0813,modelscope:ZhipuAI/GLM-5.2,gemini:gemini-3.8-flash,groq:openai/gpt-oss-120b',
  );
  const system = SYSTEM.replace('{BASE}', String(process.env.BASE_BUY_USDC ?? 2))
    .replace('{MAX_TRADE}', String(ctx.limits.maxTradeUsdc))
    .replace(
    '{MAX_DAILY}',
    String(ctx.limits.maxDailyUsdc),
  );
  let decision: Decision | undefined;
  const res = await chat(
    chain,
    [
      { role: 'system', content: system },
      {
        role: 'user',
        content: JSON.stringify({
          market: ctx.snapshot,
          analyst_brief: ctx.brief,
          wallet: ctx.wallet,
          spent_today_usdc: ctx.spentTodayUsdc,
        }),
      },
    ],
    {
      json: true,
      // A malformed decision counts as a failure, so the router falls back.
      validate: (m) => {
        decision = Decision.parse(extractJson(m.content));
      },
    },
  );
  return { decision: decision!, model: `${res.used.provider}:${res.used.model}`, log: res.log };
}
