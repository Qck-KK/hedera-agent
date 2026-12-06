// Step 1: no LLM. Check balance, create an HCS topic (later: the agent's
// decision audit trail), and write one message to it.
import {
  MirrorNodeAccountBalanceQuery,
  TopicCreateTransaction,
  TopicMessageSubmitTransaction,
} from '@hiero-ledger/sdk';
import { makeClient, hashscanTx } from './hedera.js';

const client = makeClient();
const me = client.operatorAccountId!;

const bal = await new MirrorNodeAccountBalanceQuery().setAccountId(me).execute(client);
console.log(`Account ${me.toString()} balance: ${bal.hbars.toString()}`);

const createTx = await new TopicCreateTransaction()
  .setTopicMemo('defi-agent decision log')
  .execute(client);
const topicId = (await createTx.getReceipt(client)).topicId!;
console.log(`Created topic ${topicId.toString()}  ${hashscanTx(createTx.transactionId.toString())}`);

const msgTx = await new TopicMessageSubmitTransaction()
  .setTopicId(topicId)
  .setMessage(JSON.stringify({ ts: new Date().toISOString(), event: 'hello from defi-agent' }))
  .execute(client);
await msgTx.getReceipt(client);
console.log(`Message submitted  ${hashscanTx(msgTx.transactionId.toString())}`);
console.log(`\nPut this in .env:  AUDIT_TOPIC_ID=${topicId.toString()}`);

client.close();
