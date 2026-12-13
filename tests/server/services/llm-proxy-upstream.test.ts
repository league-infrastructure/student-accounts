/**
 * The LLM proxy settings on Admin → Configuration must reach the proxy:
 * environment first, then the saved value, then the CONFIG_KEYS default.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { prisma } from '../../../server/src/services/prisma.js';
import { setConfig } from '../../../server/src/services/config.js';
import { mapModel, LlmProxyForwarderService } from '../../../server/src/services/llm-proxy-forwarder.service.js';
import {
  chatCompletionsUrl,
  modelForTier,
  resolveLlmProxyApiKey,
} from '../../../server/src/services/llm-proxy-upstream.js';

const KEYS = [
  'LLM_PROXY_MODEL_LARGE',
  'LLM_PROXY_MODEL_MEDIUM',
  'LLM_PROXY_MODEL_SMALL',
  'LLM_PROXY_BASE_URL',
  'OPENROUTER_API_KEY',
];

beforeEach(() => {
  for (const key of [...KEYS, 'LLM_PROXY_API_KEY']) vi.stubEnv(key, undefined);
});

afterEach(async () => {
  for (const key of KEYS) await setConfig(key, ''); // clears the in-memory cache
  await (prisma as any).config.deleteMany({ where: { key: { in: KEYS } } });
  vi.unstubAllEnvs();
});

describe('LLM proxy settings', () => {
  it('uses the defaults when nothing is set', () => {
    expect(modelForTier('large')).toBe('deepseek/deepseek-v4-pro');
    expect(modelForTier('medium')).toBe('deepseek/deepseek-v4-flash');
    expect(modelForTier('small')).toBe('deepseek/deepseek-v3.2');
    expect(chatCompletionsUrl()).toBe('https://openrouter.ai/api/v1/chat/completions');
  });

  it('a model saved on the admin page applies to the next request', async () => {
    await setConfig('LLM_PROXY_MODEL_LARGE', ' vendor/new-large ');
    expect(mapModel('league-large')).toBe('vendor/new-large');
    expect(mapModel('claude-opus-4-1')).toBe('vendor/new-large');
    expect(mapModel('league-medium')).toBe('deepseek/deepseek-v4-flash');
  });

  it('the environment wins over the saved value, and clearing it restores the default', async () => {
    await setConfig('LLM_PROXY_MODEL_SMALL', 'vendor/saved');
    vi.stubEnv('LLM_PROXY_MODEL_SMALL', 'vendor/from-env');
    expect(modelForTier('small')).toBe('vendor/from-env');
    vi.stubEnv('LLM_PROXY_MODEL_SMALL', undefined);
    expect(modelForTier('small')).toBe('vendor/saved');
    await setConfig('LLM_PROXY_MODEL_SMALL', '');
    expect(modelForTier('small')).toBe('deepseek/deepseek-v3.2');
  });

  it('an API key and base URL saved on the admin page reach a running forwarder', async () => {
    const forwarder = new LlmProxyForwarderService();
    expect(forwarder.isConfigured()).toBe(false);
    await setConfig('OPENROUTER_API_KEY', 'sk-or-saved');
    await setConfig('LLM_PROXY_BASE_URL', 'https://example.test/v1/chat');
    expect(forwarder.isConfigured()).toBe(true);
    expect(resolveLlmProxyApiKey()).toBe('sk-or-saved');
    expect(chatCompletionsUrl()).toBe('https://example.test/v1/chat');
  });
});
