// Multi-provider LLM router. Every provider is OpenAI-compatible; each role has
// a fallback chain like "groq:openai/gpt-oss-20b,gemini:gemini-3.8-flash".
// On 429 / 5xx / timeout / bad JSON it moves to the next model in the chain.
import OpenAI from 'openai';
import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
  ChatCompletionMessage,
} from 'openai/resources/chat/completions';
import * as dotenv from 'dotenv';
dotenv.config({ quiet: true });

type Provider = { baseURL: string; keyEnv: string };

export const PROVIDERS: Record<string, Provider> = {
  groq: { baseURL: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY' },
  modelscope: { baseURL: 'https://api-inference.modelscope.cn/v1', keyEnv: 'MODELSCOPE_API_KEY' },
  gemini: { baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/', keyEnv: 'GEMINI_API_KEY' },
  github: { baseURL: 'https://models.github.ai/inference', keyEnv: 'GITHUB_MODELS_TOKEN' },
  // amd: add when you decide to spend it
};

export type ModelRef = { provider: string; model: string };

export function parseChain(spec: string | undefined, fallback: string): ModelRef[] {
  return (spec || fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const i = s.indexOf(':');
      return { provider: s.slice(0, i), model: s.slice(i + 1) };
    });
}

const clients = new Map<string, OpenAI>();
function clientFor(provider: string): OpenAI {
  const p = PROVIDERS[provider];
  if (!p) throw new Error(`Unknown provider "${provider}"`);
  const key = process.env[p.keyEnv];
  if (!key) throw new Error(`Missing ${p.keyEnv} in .env`);
  if (!clients.has(provider)) {
    clients.set(provider, new OpenAI({ apiKey: key, baseURL: p.baseURL, timeout: 60_000, maxRetries: 0 }));
  }
  return clients.get(provider)!;
}

export type CallLog = { provider: string; model: string; ok: boolean; error?: string; ms: number };

/** One chat completion, trying each model in the chain until one succeeds. */
export async function chat(
  chain: ModelRef[],
  messages: ChatCompletionMessageParam[],
  opts: { tools?: ChatCompletionTool[]; json?: boolean; validate?: (m: ChatCompletionMessage) => void } = {},
): Promise<{ message: ChatCompletionMessage; used: ModelRef; log: CallLog[] }> {
  const log: CallLog[] = [];
  for (const ref of chain) {
    const t0 = Date.now();
    try {
      const client = clientFor(ref.provider);
      const base = { model: ref.model, messages, temperature: 0.2, ...(opts.tools ? { tools: opts.tools } : {}) };
      let res;
      try {
        res = await client.chat.completions.create(
          opts.json ? { ...base, response_format: { type: 'json_object' as const } } : base,
        );
      } catch (e: any) {
        // Some providers reject response_format; retry once without it.
        if (opts.json && e?.status === 400) res = await client.chat.completions.create(base);
        else throw e;
      }
      const message = res.choices[0]?.message;
      if (!message) throw new Error('empty response');
      opts.validate?.(message);
      log.push({ ...ref, ok: true, ms: Date.now() - t0 });
      return { message, used: ref, log };
    } catch (e: any) {
      const error = `${e?.status ?? ''} ${e?.message ?? e}`.trim().slice(0, 200);
      log.push({ ...ref, ok: false, error, ms: Date.now() - t0 });
      console.warn(`[router] ${ref.provider}:${ref.model} failed -> ${error}`);
    }
  }
  throw Object.assign(new Error('All models in chain failed'), { log });
}

/** Pull a JSON object out of a reply, tolerating ```json fences or prose around it. */
export function extractJson(text: string | null | undefined): unknown {
  if (!text) throw new Error('no content');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object in reply');
  return JSON.parse(raw.slice(start, end + 1));
}
