/**
 * Live OpenRouter settings shared by the LLM proxy and the merge evaluator.
 *
 * Everything here goes through `getConfig` on every call (environment, then
 * Admin → Configuration, then the default in CONFIG_KEYS), so a change on the
 * admin page applies to the next request without a restart.
 */

import { getConfig } from './config.js';

export type LlmTier = 'large' | 'medium' | 'small';

const MODEL_CONFIG_KEY: Readonly<Record<LlmTier, string>> = {
  large: 'LLM_PROXY_MODEL_LARGE',
  medium: 'LLM_PROXY_MODEL_MEDIUM',
  small: 'LLM_PROXY_MODEL_SMALL',
};

/** The OpenRouter model id currently configured for a League tier. */
export function modelForTier(tier: LlmTier): string {
  return (getConfig(MODEL_CONFIG_KEY[tier]) ?? '').trim();
}

/** The chat completions URL currently configured. */
export function chatCompletionsUrl(): string {
  return (getConfig('LLM_PROXY_BASE_URL') ?? '').trim();
}

/**
 * Resolve the OpenRouter API key.
 *
 * Precedence: OPENROUTER_API_KEY (environment, then Admin → Configuration),
 * then the LLM_PROXY_API_KEY environment alias, then ''.
 *
 * Ignores the placeholder shipped in secrets.env.example
 * ("your-anthropic-api-key").
 */
export function resolveLlmProxyApiKey(): string {
  const raw = getConfig('OPENROUTER_API_KEY') ?? process.env.LLM_PROXY_API_KEY ?? '';
  return raw === 'your-anthropic-api-key' ? '' : raw;
}
