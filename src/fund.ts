// One-off setup: associate USDC and swap some HBAR into USDC as the DCA budget.
// Usage: npm run fund -- 200     (sells 200 HBAR for USDC)
import { makeClient } from './hedera.js';
import { getWallet } from './data.js';
import { ensureUsdcAssociated, quoteExactInput, swapHbarForUsdc } from './saucerswap.js';
import { CONFIG } from './config.js';

const hbar = Number(process.argv[2] ?? 200);
const client = makeClient();
try {
  const w = await getWallet(client.operatorAccountId!.toString());
  console.log('wallet before', w);
  const assoc = await ensureUsdcAssociated(client, w.usdc_associated);
  if (assoc) console.log('associated USDC', assoc);
  const q = await quoteExactInput(CONFIG.saucerswap.whbarToken, CONFIG.pair.quote.id, BigInt(hbar * 1e8));
  console.log(`quote: ${hbar} HBAR -> ${Number(q) / 1e6} USDC`);
  if (process.argv.includes('--quote-only')) process.exit(0);
  const r = await swapHbarForUsdc(client, hbar);
  console.log('swap', r);
  await new Promise((res) => setTimeout(res, 6000)); // mirror node lag
  console.log('wallet after', await getWallet(client.operatorAccountId!.toString()));
} finally {
  client.close();
}
