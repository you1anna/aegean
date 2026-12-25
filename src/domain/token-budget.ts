import { TokenPolicySchema, safeInteger, type TokenPolicy } from './model-policy.js';
export interface TokenReservation { allowance: number; consumed?: number }
export type TokenLedger = Record<string, TokenReservation>;
export function tokenStatus(entries: TokenLedger, policy: TokenPolicy) {
  TokenPolicySchema.parse(policy);
  let consumed = 0, reserved = 0, unknown = 0, exceeded = false;
  for (const item of Object.values(entries)) {
    safeInteger.positive().parse(item.allowance);
    if (item.consumed === undefined) { reserved += item.allowance; unknown++; }
    else { safeInteger.parse(item.consumed); consumed += item.consumed; exceeded ||= item.consumed >= item.allowance; }
  }
  safeInteger.parse(consumed + reserved);
  return { enforcement: policy.enforcement, consumed, reserved, remaining: Math.max(0, policy.maxTokensPerRun - consumed - reserved), unknown, exceeded: exceeded || consumed >= policy.maxTokensPerRun };
}
export interface Admission {
  calls: number;
  tokens: ReturnType<typeof tokenStatus> | null;
  perCall: number;
}

function callBlock(usage: Admission, maxCalls: number) {
  const { tokens, perCall, calls } = usage;
  if (!tokens) return 'explicit token policy required before model execution';
  if (tokens.unknown) return 'unknown token usage; allowance remains reserved';
  if (calls >= maxCalls) return 'model-call usage budget exhausted; no process started';
  if (tokens.enforcement === 'strict') return 'strict token caps unsupported by the pinned subscription adapters; no process started';
  if (tokens.exceeded || tokens.remaining < perCall) return 'token allowance exhausted; no process started';
  return undefined;
}

export function pausedCallBlock(state: string | undefined, usage: Admission, maxCalls: number) {
  if (!state || !['requested', 'spec-approved', 'building', 'reviewing'].includes(state)) return undefined;
  return callBlock(usage, maxCalls);
}

export function reserveTokens(entries: TokenLedger, key: string, policy: TokenPolicy, maxCalls = Number.MAX_SAFE_INTEGER): TokenLedger {
  if (!/^[\w-]+$/.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('invalid token effect key');
  const tokens = tokenStatus(entries, policy);
  if (Object.hasOwn(entries, key)) return entries;
  const blocked = callBlock({ calls: Object.keys(entries).length, tokens, perCall: policy.maxTokensPerCall }, maxCalls);
  if (blocked) throw new Error(blocked);
  return { ...entries, [key]: { allowance: policy.maxTokensPerCall } };
}
export function settleTokens(entries: TokenLedger, key: string, total: number): TokenLedger {
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('invalid token usage');
  const item = entries[key]; if (!item) throw new Error('token reservation missing');
  if (item.consumed !== undefined && item.consumed !== total) throw new Error('conflicting token settlement');
  return { ...entries, [key]: { ...item, consumed: total } };
}
