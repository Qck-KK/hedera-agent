// Step 2: an LLM agent with Hedera tools (Hedera Agent Kit + LangChain).
// Works with any OpenAI-compatible API (OpenAI, DeepSeek, ...) via LLM_BASE_URL.
import { AgentMode } from '@hashgraph/hedera-agent-kit';
import {
  allCorePlugins,
  GET_HBAR_BALANCE_QUERY_TOOL,
  GET_ACCOUNT_TOKEN_BALANCES_QUERY_TOOL,
  GET_EXCHANGE_RATE_TOOL,
  TRANSFER_HBAR_TOOL,
  SUBMIT_TOPIC_MESSAGE_TOOL,
} from '@hashgraph/hedera-agent-kit/plugins';
import { HederaLangchainToolkit } from '@hashgraph/hedera-agent-kit-langchain';
import { ChatOpenAI } from '@langchain/openai';
import { createAgent } from 'langchain';
import { makeClient } from './hedera.js';

const client = makeClient();

const toolkit = new HederaLangchainToolkit({
  client,
  configuration: {
    plugins: allCorePlugins,
    // Only load the tools we need: all 44 tools ≈ 35k tokens per request,
    // these 5 ≈ 4k. Add more here as the strategy needs them.
    tools: [
      GET_HBAR_BALANCE_QUERY_TOOL,
      GET_ACCOUNT_TOKEN_BALANCES_QUERY_TOOL,
      GET_EXCHANGE_RATE_TOOL,
      TRANSFER_HBAR_TOOL,
      SUBMIT_TOPIC_MESSAGE_TOOL,
    ],
    context: { mode: AgentMode.AUTONOMOUS },
  },
});

const model = new ChatOpenAI({
  model: process.env.LLM_MODEL ?? 'gpt-4o-mini',
  apiKey: process.env.LLM_API_KEY,
  configuration: process.env.LLM_BASE_URL ? { baseURL: process.env.LLM_BASE_URL } : undefined,
});

const agent = createAgent({
  model,
  tools: toolkit.getTools(),
  systemPrompt: 'You are a DeFi agent on Hedera testnet. Use the tools to act; be concise.',
});

const question = process.argv.slice(2).join(' ') || "What's my HBAR balance?";
const res = await agent.invoke({ messages: [{ role: 'user', content: question }] });
console.log(res.messages[res.messages.length - 1].content);

client.close();
