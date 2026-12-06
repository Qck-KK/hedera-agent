// Write each cycle's record to the HCS topic (public, tamper-evident log).
import { TopicMessageSubmitTransaction } from '@hiero-ledger/sdk';
import type { Client } from '@hiero-ledger/sdk';
import { CONFIG } from './config.js';
import { hashscanTx } from './hedera.js';

const MAX_BYTES = 1000; // keep each message in a single HCS chunk

export async function audit(client: Client, record: Record<string, unknown>): Promise<string | null> {
  if (!CONFIG.auditTopicId) {
    console.warn('[audit] AUDIT_TOPIC_ID not set, skipping');
    return null;
  }
  let msg = JSON.stringify(record);
  if (Buffer.byteLength(msg) > MAX_BYTES) msg = msg.slice(0, MAX_BYTES - 20) + '…(truncated)"}';
  const tx = await new TopicMessageSubmitTransaction().setTopicId(CONFIG.auditTopicId).setMessage(msg).execute(client);
  await tx.getReceipt(client);
  return hashscanTx(tx.transactionId.toString());
}
