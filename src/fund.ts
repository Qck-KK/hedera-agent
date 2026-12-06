// One-off setup: associate USDC and swap some HBAR into USDC as the DCA budget.
// Usage: npm run fund -- 200     (sells 200 HBAR for USDC)
import { makeClient } from './hedera.js';
import { getWallet } from './data.js';
import { associateToken, ensureUsdcAssociated, overridePair, quoteExactInput, swapHbarForUsdc } from './saucerswap.js';
import { CONFIG } from './config.js';

const hbar = Number(process.argv[2] ?? 200);
// Optional: --token 0.0.x --fee 3000 --decimals 6 to use another HBAR pool
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const altToken = arg('--token');
const client = makeClient();
try {
  const w = await getWallet(client.operatorAccountId!.toString());
  console.log('wallet before', w);
  let outToken = CONFIG.pair.quote.id;
  let fee = CONFIG.pair.feeTier;
  let dec = CONFIG.pair.quote.decimals;
  if (altToken) {
    outToken = altToken; fee = Number(arg('--fee') ?? 3000); dec = Number(arg('--decimals') ?? 6);
    overridePair(outToken, fee, dec);
    try { console.log('associated', altToken, await associateToken(client, altToken)); }
    catch (e: any) { console.log('associate skipped:', String(e?.message ?? e).slice(0, 80)); }
  } else {
    const assoc = await ensureUsdcAssociated(client, w.usdc_associated);
    if (assoc) console.log('associated USDC', assoc);
  }
  const q = await quoteExactInput(CONFIG.saucerswap.whbarToken, outToken, BigInt(hbar * 1e8), fee);
  console.log(`quote: ${hbar} HBAR -> ${Number(q) / 10 ** dec} of ${outToken}`);
  if (process.argv.includes('--quote-only')) process.exit(0);
  const r = await swapHbarForUsdc(client, hbar);
  console.log('swap', r);
  await new Promise((res) => setTimeout(res, 6000)); // mirror node lag
  console.log('wallet after', await getWallet(client.operatorAccountId!.toString()));
} finally {
  client.close();
}
