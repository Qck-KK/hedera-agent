// SaucerSwap V2 on Hedera testnet: quote (QuoterV2 via mirror node), token
// association, allowance, and exact-input swaps through the SwapRouter.
// Calldata is ABI-encoded with ethers and sent with ContractExecuteTransaction.
import {
  AccountAllowanceApproveTransaction,
  AccountId,
  ContractExecuteTransaction,
  ContractId,
  Hbar,
  TokenAssociateTransaction,
  TokenId,
  type Client,
} from '@hiero-ledger/sdk';
import { Interface, getBytes } from 'ethers';
import { CONFIG } from './config.js';
import { hashscanTx } from './hedera.js';

const ROUTER_ABI = [
  'function exactInput((bytes path, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum)) payable returns (uint256 amountOut)',
  'function refundETH() payable',
  'function unwrapWHBAR(uint256 amountMinimum, address recipient) payable',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
];
const QUOTER_ABI = [
  'function quoteExactInput(bytes path, uint256 amountIn) returns (uint256 amountOut, uint160[] sqrtPriceX96AfterList, uint32[] initializedTicksCrossedList, uint256 gasEstimate)',
];
const router = new Interface(ROUTER_ABI);
const quoter = new Interface(QUOTER_ABI);

const evm = (id: string, kind: 'token' | 'contract' | 'account') =>
  '0x' +
  (kind === 'token'
    ? TokenId.fromString(id).toEvmAddress()
    : kind === 'contract'
      ? ContractId.fromString(id).toEvmAddress()
      : AccountId.fromString(id).toEvmAddress());

const { swapRouter, quoterV2, whbarToken } = CONFIG.saucerswap;
const USDC = { ...CONFIG.pair.quote };
let FEE = CONFIG.pair.feeTier;
export function overridePair(tokenId: string, fee: number, decimals: number) {
  USDC.id = tokenId; USDC.decimals = decimals; FEE = fee;
}
const SLIPPAGE = Number(process.env.MAX_SLIPPAGE_PCT ?? 1) / 100;
const GAS = Number(process.env.SWAP_GAS ?? 1_000_000);

function encodePath(tokens: string[], fee: number): string {
  const feeHex = fee.toString(16).padStart(6, '0');
  return '0x' + tokens.map((t) => evm(t, 'token').slice(2)).join(feeHex);
}

/** Read-only quote via the mirror node (no gas, no signature). */
export async function quoteExactInput(tokenIn: string, tokenOut: string, amountIn: bigint, fee = FEE): Promise<bigint> {
  const data = quoter.encodeFunctionData('quoteExactInput', [encodePath([tokenIn, tokenOut], fee), amountIn]);
  const r = await fetch(`${CONFIG.mirrorNode}/api/v1/contracts/call`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data, to: evm(quoterV2, 'contract'), block: 'latest', estimate: false }),
  });
  const body = (await r.json()) as any;
  if (!r.ok || !body.result) throw new Error(`quote failed: ${r.status} ${JSON.stringify(body).slice(0, 300)}`);
  return quoter.decodeFunctionResult('quoteExactInput', body.result).amountOut as bigint;
}

export async function ensureUsdcAssociated(client: Client, associated: boolean) {
  if (associated) return null;
  return associateToken(client, USDC.id);
}

export async function associateToken(client: Client, tokenId: string) {
  const tx = await new TokenAssociateTransaction()
    .setAccountId(client.operatorAccountId!)
    .setTokenIds([tokenId])
    .execute(client);
  await tx.getReceipt(client);
  return hashscanTx(tx.transactionId.toString());
}

/** The account's real EVM address (ECDSA accounts use their key-derived alias;
 *  the long-zero form makes HTS transfers fail with INVALID_ALIAS_KEY). */
async function accountEvm(accountId: string): Promise<string> {
  const r = await fetch(`${CONFIG.mirrorNode}/api/v1/accounts/${accountId}`);
  const a = (await r.json()) as any;
  return a.evm_address || evm(accountId, 'account');
}

const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 300);
const minOut = (q: bigint) => (q * BigInt(Math.round((1 - SLIPPAGE) * 10_000))) / 10_000n;

export type SwapResult = { txUrl: string; amountIn: string; quotedOut: string; minOut: string };

/** Sell HBAR for USDC (used to fund the DCA budget). */
export async function swapHbarForUsdc(client: Client, hbar: number): Promise<SwapResult> {
  const amountIn = BigInt(Math.round(hbar * 1e8)); // tinybar
  const quoted = await quoteExactInput(whbarToken, USDC.id, amountIn);
  const params = {
    path: encodePath([whbarToken, USDC.id], FEE),
    recipient: await accountEvm(client.operatorAccountId!.toString()),
    deadline: deadline(),
    amountIn,
    amountOutMinimum: minOut(quoted),
  };
  const data = router.encodeFunctionData('multicall', [
    [router.encodeFunctionData('exactInput', [params]), router.encodeFunctionData('refundETH')],
  ]);
  const tx = await new ContractExecuteTransaction()
    .setContractId(swapRouter)
    .setGas(GAS)
    .setPayableAmount(Hbar.fromTinybars(amountIn.toString()))
    .setFunctionParameters(getBytes(data))
    .execute(client);
  await tx.getReceipt(client);
  return {
    txUrl: hashscanTx(tx.transactionId.toString()),
    amountIn: `${hbar} HBAR`,
    quotedOut: `${Number(quoted) / 10 ** USDC.decimals} USDC`,
    minOut: `${Number(params.amountOutMinimum) / 10 ** USDC.decimals} USDC`,
  };
}

/** Buy HBAR with USDC (the DCA buy). Approves the router, swaps, unwraps WHBAR. */
export async function swapUsdcForHbar(client: Client, usdc: number): Promise<SwapResult> {
  const me = client.operatorAccountId!.toString();
  const amountIn = BigInt(Math.round(usdc * 10 ** USDC.decimals));
  const quoted = await quoteExactInput(USDC.id, whbarToken, amountIn);

  const approve = await new AccountAllowanceApproveTransaction()
    .approveTokenAllowance(USDC.id, me, swapRouter, amountIn)
    .execute(client);
  await approve.getReceipt(client);

  const params = {
    path: encodePath([USDC.id, whbarToken], FEE),
    recipient: evm(swapRouter, 'contract'), // router holds WHBAR, then unwraps to us
    deadline: deadline(),
    amountIn,
    amountOutMinimum: minOut(quoted),
  };
  const data = router.encodeFunctionData('multicall', [
    [
      router.encodeFunctionData('exactInput', [params]),
      router.encodeFunctionData('unwrapWHBAR', [0n, await accountEvm(me)]),
    ],
  ]);
  const tx = await new ContractExecuteTransaction()
    .setContractId(swapRouter)
    .setGas(GAS)
    .setFunctionParameters(getBytes(data))
    .execute(client);
  await tx.getReceipt(client);
  return {
    txUrl: hashscanTx(tx.transactionId.toString()),
    amountIn: `${usdc} USDC`,
    quotedOut: `${Number(quoted) / 1e8} HBAR`,
    minOut: `${Number(params.amountOutMinimum) / 1e8} HBAR`,
  };
}
