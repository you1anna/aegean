import { z } from 'zod';
import { ExecutionBudget } from './budgets.js';
import { TokenPolicySchema, type TokenPolicy } from './model-policy.js';
import { digest } from './digest.js';
export const PilotLimitsSchema = z.object({
  schemaVersion: z.literal(1), expiresInMinutes: z.number().int().min(1).max(1440),
  maxModelCalls: z.number().int(), activeMinutes: z.number().int().positive(),
  maxRepairs: z.number().int(), maxRevisions: z.number().int(),
}).strict();
export function parsePilotLimits(value: unknown, now = Date.now()) {
  const limits = PilotLimitsSchema.parse(value);
  const budget = ExecutionBudget.parse({ maxModelCalls: limits.maxModelCalls, activeTimeoutMs: limits.activeMinutes * 60_000, maxRepairs: limits.maxRepairs, maxRevisions: limits.maxRevisions });
  const expiresAt = now + limits.expiresInMinutes * 60_000;
  if (!Number.isSafeInteger(expiresAt)) throw new Error('invalid pilot expiry');
  return { expiresAt, budget, limitsDigest: digest(JSON.stringify(limits)) };
}

export const MAX_WINDOW_RUNS = 4;
export const WindowCount = z.number().int().min(1).max(MAX_WINDOW_RUNS);
export function assertWindowTime(start: number, end: number, now = Date.now()): void {
  if (![start, end, now].every(Number.isSafeInteger) || start <= 0 || now < start || end - start > 86_400_000)
    throw new Error('invalid pilot window interval');
  if (now >= end) throw new Error('pilot window expired');
}

/** One slot reserves an entire pilot allowance, even if the run stops early. */
export function windowTotals(count: number, budget: ExecutionBudget, tokens: TokenPolicy) {
  WindowCount.parse(count);
  ExecutionBudget.parse(budget);
  TokenPolicySchema.parse(tokens);
  if (tokens.enforcement !== 'monitored') throw new Error('strict token caps unsupported');
  const totals = {
    maxModelCalls: count * budget.maxModelCalls, activeMinutes: count * budget.activeTimeoutMs / 60_000,
    maxRepairs: count * budget.maxRepairs, maxRevisions: count * budget.maxRevisions,
    monitoredTokens: count * tokens.maxTokensPerRun,
  };
  if (!Object.values(totals).every(Number.isSafeInteger)) throw new Error('invalid pilot window totals');
  return totals;
}
