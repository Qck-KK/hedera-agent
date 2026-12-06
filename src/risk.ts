// Risk guard: deterministic code, no LLM. The decider proposes, this disposes.
import { CONFIG } from './config.js';
import type { Decision } from './roles/decider.js';

export type RiskVerdict = { approved: boolean; amount_usdc: number; reasons: string[] };

export function checkRisk(
  d: Decision,
  s: { spentTodayUsdc: number; walletUsdc: number; minutesSinceLastTrade: number | null },
): RiskVerdict {
  const r = CONFIG.risk;
  const reasons: string[] = [];
  if (d.action === 'hold') return { approved: false, amount_usdc: 0, reasons: ['decider chose hold'] };

  let amt = d.amount_usdc;
  if (!(amt > 0)) reasons.push('amount must be > 0');
  if (d.confidence < r.minConfidence) reasons.push(`confidence ${d.confidence} < ${r.minConfidence}`);
  if (s.minutesSinceLastTrade !== null && s.minutesSinceLastTrade < r.minMinutesBetweenTrades)
    reasons.push(`cooldown: last trade ${s.minutesSinceLastTrade.toFixed(0)} min ago`);
  if (amt > r.maxTradeUsdc) {
    reasons.push(`clipped ${amt} -> ${r.maxTradeUsdc} (max per trade)`);
    amt = r.maxTradeUsdc;
  }
  const dailyLeft = r.maxDailyUsdc - s.spentTodayUsdc;
  if (dailyLeft <= 0) reasons.push('daily limit reached');
  else if (amt > dailyLeft) {
    reasons.push(`clipped ${amt} -> ${dailyLeft} (daily limit)`);
    amt = dailyLeft;
  }
  if (amt > s.walletUsdc) reasons.push(`insufficient USDC: have ${s.walletUsdc}`);

  const blocking = reasons.filter((x) => !x.startsWith('clipped'));
  return { approved: blocking.length === 0, amount_usdc: blocking.length ? 0 : +amt.toFixed(6), reasons };
}
