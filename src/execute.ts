// Executor: plain code. Dry run only for now; SaucerSwap integration comes next.
import type { Client } from '@hiero-ledger/sdk';
import { CONFIG } from './config.js';

export type ExecResult = { executed: boolean; dryRun: boolean; txUrl?: string; note: string };

export async function executeBuy(_client: Client, amountUsdc: number): Promise<ExecResult> {
  return { executed: false, dryRun: true, note: `DRY RUN: would swap ${amountUsdc} USDC -> HBAR on pool ${CONFIG.pair.poolContract}` };
}
