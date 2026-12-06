// Analyst: cheap/fast model with TWO read-only tools. It can look things up,
// but it cannot move money. Output: a short JSON brief for the decider.
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions';
import { chat, extractJson, parseChain, type CallLog } from '../llm/router.js';
import { getCandles, realizedVol } from '../data.js';
import { z } from 'zod';

const TOOLS: ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'get_price_history',
      description: 'HBAR/USDT candles from Binance. Returns close prices and realised vol.',
      parameters: {
        type: 'object',
        properties: {
          interval: { type: 'string', enum: ['5m', '15m', '1h', '4h', '1d'] },
          limit: { type: 'integer', minimum: 10, maximum: 200 },
        },
        required: ['interval', 'limit'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_volume_profile',
      description: 'Recent HBAR/USDT volume vs its average, to spot unusual activity.',
      parameters: { type: 'object', properties: { interval: { type: 'string', enum: ['15m', '1h'] } }, required: ['interval'] },
    },
  },
];

const PER_YEAR: Record<string, number> = { '5m': 105120, '15m': 35040, '1h': 8760, '4h': 2190, '1d': 365 };

async function runTool(name: string, args: any): Promise<unknown> {
  if (name === 'get_price_history') {
    const limit = Math.min(Math.max(Number(args.limit) || 50, 10), 200);
    const interval = PER_YEAR[args.interval] ? args.interval : '1h';
    const c = await getCandles(interval, limit);
    return {
      interval,
      closes: c.map((x) => +x.c.toFixed(5)),
      realized_vol_annualized: +realizedVol(c, PER_YEAR[interval]).toFixed(3),
    };
  }
  if (name === 'get_volume_profile') {
    const c = await getCandles(args.interval === '15m' ? '15m' : '1h', 48);
    const avg = c.slice(0, -4).reduce((a, x) => a + x.v, 0) / (c.length - 4);
    const recent = c.slice(-4).reduce((a, x) => a + x.v, 0) / 4;
    return { recent_avg_volume: Math.round(recent), baseline_avg_volume: Math.round(avg), ratio: +(recent / avg).toFixed(2) };
  }
  throw new Error(`unknown tool ${name}`);
}

export const AnalystBrief = z.object({
  regime: z.enum(['calm', 'trending_up', 'trending_down', 'volatile', 'unclear']),
  summary: z.string().max(600),
  key_numbers: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
});
export type AnalystBrief = z.infer<typeof AnalystBrief>;

const SYSTEM = `You are a market analyst for HBAR. You may call the read-only tools to look at price and volume.
Then reply with ONLY a JSON object:
{"regime": "calm|trending_up|trending_down|volatile|unclear", "summary": "<=3 sentences, numbers not adjectives", "key_numbers": {...}}
You do not make trading decisions.`;

export async function runAnalyst(snapshot: unknown): Promise<{ brief: AnalystBrief; log: CallLog[] }> {
  const chain = parseChain(process.env.ANALYST_CHAIN, 'groq:openai/gpt-oss-20b,groq:openai/gpt-oss-120b,gemini:gemini-3.8-flash');
  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: `Current snapshot:\n${JSON.stringify(snapshot)}` },
  ];
  const log: CallLog[] = [];
  for (let step = 0; step < 4; step++) {
    const last = step === 3; // final step: no tools, force an answer
    const res = await chat(chain, messages, last ? { json: true } : { tools: TOOLS });
    log.push(...res.log);
    const msg = res.message;
    const calls = (msg.tool_calls ?? []).filter((c) => c.type === 'function');
    if (!calls.length) {
      return { brief: AnalystBrief.parse(extractJson(msg.content)), log };
    }
    messages.push(msg);
    for (const call of calls) {
      let out: unknown;
      try {
        out = await runTool(call.function.name, JSON.parse(call.function.arguments || '{}'));
      } catch (e: any) {
        out = { error: String(e?.message ?? e) };
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(out) });
    }
  }
  throw new Error('analyst did not finish');
}
