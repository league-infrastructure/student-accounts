/**
 * Look up what a finished request cost from OpenRouter's generation record.
 *
 * Responses normally carry `usage.cost`, but only at the very end, so a
 * request the client cancelled never delivers it. OpenRouter still bills what
 * was generated and keeps a record, `GET /api/v1/generation?id=<X-Generation-Id>`.
 * The record is not there immediately: it answered 404 for 6 to 13 seconds
 * when measured (2026-12-13), hence the retries.
 */

import { setTimeout as sleep } from 'node:timers/promises';

const GENERATION_URL = 'https://openrouter.ai/api/v1/generation';
const ATTEMPT_TIMEOUT_MS = 10_000;

/** Wait before each attempt. The last attempt is about 70 seconds in. */
export const GENERATION_LOOKUP_DELAYS_MS: readonly number[] = [5_000, 5_000, 10_000, 20_000, 30_000];

export type GenerationUsage = {
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
};

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** The recorded cost and native token counts, or null if every attempt failed. */
export async function fetchGenerationUsage(
  apiKey: string,
  generationId: string,
  delaysMs: readonly number[] = GENERATION_LOOKUP_DELAYS_MS,
): Promise<GenerationUsage | null> {
  for (const delay of delaysMs) {
    // ref: false so a pending lookup never holds up process shutdown.
    await sleep(delay, undefined, { ref: false });
    try {
      const response = await fetch(`${GENERATION_URL}?id=${encodeURIComponent(generationId)}`, {
        headers: { authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
      });
      if (!response.ok) continue;
      const { data } = (await response.json()) as { data?: Record<string, unknown> };
      const cost = data?.total_cost;
      if (typeof cost !== 'number' || !Number.isFinite(cost)) continue;
      return {
        costUsd: cost,
        inputTokens: count(data?.native_tokens_prompt),
        outputTokens: count(data?.native_tokens_completion),
      };
    } catch {
      // Network error, timeout or bad JSON: try again.
    }
  }
  return null;
}
