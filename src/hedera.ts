// Shared Hedera client setup. Reads ACCOUNT_ID / PRIVATE_KEY from .env.
import { Client, PrivateKey } from '@hiero-ledger/sdk';
import * as dotenv from 'dotenv';

dotenv.config({ quiet: true });

export function loadKey(raw: string): PrivateKey {
  const k = raw.trim().replace(/^0x/, '');
  // DER-encoded keys (Portal's "DER Encoded Private Key") start with 30..
  if (k.startsWith('30')) return PrivateKey.fromStringDer(k);
  const type = (process.env.KEY_TYPE ?? 'ECDSA').toUpperCase();
  return type === 'ED25519' ? PrivateKey.fromStringED25519(k) : PrivateKey.fromStringECDSA(k);
}

export function makeClient(): Client {
  const id = process.env.ACCOUNT_ID;
  const key = process.env.PRIVATE_KEY;
  if (!id || !key) throw new Error('Missing ACCOUNT_ID or PRIVATE_KEY in .env');
  return Client.forTestnet().setOperator(id, loadKey(key));
}

export const hashscanTx = (txId: string) =>
  `https://hashscan.io/testnet/transaction/${txId}`;
