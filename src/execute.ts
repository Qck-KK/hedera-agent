// Executor: plain code. Quotes first, then swaps with slippage protection.
import type { Client } from '@hiero-ledger/sdk';
import { CONFIG } from './config.js';
import { quoteExactInput, swapUsdcForHbar } from './saucerswap.js';

export type ExecResult = { executed: boolean; dryRun: boolean; txUrl?: string; note: string };

export async function executeBuy(client: Client, amountUsdc: number): Promise<ExecResult> {
  if (CONFIG.dryRun) {
    const q = await quoteExactInput(
      CONFIG.pair.quote.id,
      CONFIG.saucerswap.whbarToken,
      BigInt(Math.round(amountUsdc * 10 ** CONFIG.pair.quote.decimals)),
    );
    return { executed: false, dryRun: true, note: `DRY RUN: ${amountUsdc} USDC would buy ~${Number(q) / 1e8} HBAR` };
  }
  const r = await swapUsdcForHbar(client, amountUsdc);
  return { executed: true, dryRun: false, txUrl: r.txUrl, note: `${r.amountIn} -> quoted ${r.quotedOut} (min ${r.minOut})` };
}
