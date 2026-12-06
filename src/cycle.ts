// One decision cycle: data -> analyst -> decider -> risk -> execute -> audit.
// Usage: npm run cycle            (one cycle)
//        npm run cycle -- --loop 15   (every 15 minutes)
import { makeClient } from './hedera.js';
import { CONFIG } from './config.js';
import { getMarketSnapshot, getWallet } from './data.js';
import { runAnalyst } from './roles/analyst.js';
import { runDecider } from './roles/decider.js';
import { checkRisk } from './risk.js';
import { executeBuy } from './execute.js';
import { audit } from './audit.js';
import { loadState, saveState } from './state.js';

async function cycle() {
  const client = makeClient();
  const account = client.operatorAccountId!.toString();
  const state = loadState();
  try {
    const [snapshot, wallet] = await Promise.all([getMarketSnapshot(), getWallet(account)]);
    console.log('market', snapshot);
    console.log('wallet', wallet);

    const { brief, log: aLog } = await runAnalyst(snapshot);
    console.log('analyst', brief);

    const { decision, model, log: dLog } = await runDecider({
      snapshot,
      brief,
      wallet,
      spentTodayUsdc: state.spentTodayUsdc,
      limits: { maxTradeUsdc: CONFIG.risk.maxTradeUsdc, maxDailyUsdc: CONFIG.risk.maxDailyUsdc },
    });
    console.log('decision', model, decision);

    const minutesSince = state.lastTradeAt ? (Date.now() - state.lastTradeAt) / 60000 : null;
    const verdict = checkRisk(decision, {
      spentTodayUsdc: state.spentTodayUsdc,
      walletUsdc: wallet.usdc,
      minutesSinceLastTrade: minutesSince,
    });
    console.log('risk', verdict);

    let exec = null;
    if (verdict.approved) {
      exec = await executeBuy(client, verdict.amount_usdc);
      console.log('exec', exec);
      if (exec.executed) {
        state.spentTodayUsdc += verdict.amount_usdc;
        state.lastTradeAt = Date.now();
        saveState(state);
      }
    }

    const url = await audit(client, {
      v: 1,
      ts: new Date().toISOString(),
      price: snapshot.price,
      volatility24h: snapshot.volatility_24h_annualized,
      regime: brief.regime,
      analyst: aLog.find((l) => l.ok)?.model,
      decider: model,
      decision,
      risk: { approved: verdict.approved, amount: verdict.amount_usdc, reasons: verdict.reasons },
      exec: exec ? { executed: exec.executed, dryRun: exec.dryRun, tx: exec.txUrl } : null,
    });
    if (url) console.log('audit', url);
  } finally {
    client.close();
  }
}

const i = process.argv.indexOf('--loop');
if (i >= 0) {
  const minutes = Number(process.argv[i + 1] || 15);
  console.log(`Looping every ${minutes} min (DRY_RUN=${CONFIG.dryRun})`);
  for (;;) {
    try {
      await cycle();
    } catch (e) {
      console.error('cycle failed:', e);
    }
    await new Promise((r) => setTimeout(r, minutes * 60_000));
  }
} else {
  await cycle();
}
