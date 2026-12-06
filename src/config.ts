// All addresses and limits live here, in code. The LLMs never pick token IDs,
// pools or amounts outside these bounds.
import * as dotenv from 'dotenv';
dotenv.config({ quiet: true });

const num = (k: string, d: number) => (process.env[k] ? Number(process.env[k]) : d);

export const CONFIG = {
  network: 'testnet' as const,
  mirrorNode: 'https://testnet.mirrornode.hedera.com',

  // SaucerSwap V2 on Hedera testnet (docs.saucerswap.finance/developers/contracts)
  saucerswap: {
    swapRouter: '0.0.1414040',
    quoterV2: '0.0.1390002',
    whbarToken: '0.0.15058',
  },

  // Whitelisted trading pair. Testnet pool 91: USDC/HBAR, fee 0.30%.
  // Never take token IDs from API text: testnet has pools whose token *names*
  // contain prompt-injection instructions.
  pair: {
    base: { symbol: 'HBAR', id: '0.0.15058', decimals: 8 },
    quote: { symbol: 'USDC', id: '0.0.5449', decimals: 6 },
    poolContract: '0.0.9283328',
    feeTier: 3000,
  },

  // Real market data drives decisions (testnet pool prices are meaningless).
  marketSymbol: 'HBARUSDT', // Binance spot

  risk: {
    maxTradeUsdc: num('MAX_TRADE_USDC', 5),
    maxDailyUsdc: num('MAX_DAILY_USDC', 20),
    minConfidence: num('MIN_CONFIDENCE', 0.5),
    minMinutesBetweenTrades: num('MIN_MINUTES_BETWEEN_TRADES', 10),
  },

  auditTopicId: process.env.AUDIT_TOPIC_ID ?? '',
  dryRun: (process.env.DRY_RUN ?? 'true') !== 'false',
};
