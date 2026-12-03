import 'server-only';
// Process-local, bounded counters. Never retain identity, query text, URLs or errors.
const state = {
  startedAt: Date.now(),
  apiErrors: 0,
  serverErrors: 0,
  transactions: 0,
  failedTransactions: 0,
  totalTransactionMs: 0,
  maxTransactionMs: 0,
  idleConnectionErrors: 0,
};
export function recordApiError(status: number, requestId: string) {
  state.apiErrors++;
  if (status >= 500) {
    state.serverErrors++;
    console.error(JSON.stringify({event: 'api_failure', status, requestId}));
  }
}
export function recordTransaction(durationMs: number, failed: boolean) {
  state.transactions++;
  if (failed) state.failedTransactions++;
  state.totalTransactionMs += durationMs;
  state.maxTransactionMs = Math.max(state.maxTransactionMs, durationMs);
}
export function recordIdleConnectionError(error?: unknown) {
  state.idleConnectionErrors++;
  // The code only (for example ECONNRESET or 57P01), never the message, which can name hosts.
  const code = (error as {code?: unknown} | undefined)?.code;
  console.error(
    JSON.stringify({event: 'database_idle_connection_error', code: typeof code === 'string' ? code : undefined})
  );
}
export function monitoringSnapshot() {
  return {
    scope: 'current_process',
    uptimeSeconds: Math.floor((Date.now() - state.startedAt) / 1000),
    apiErrors: state.apiErrors,
    serverErrors: state.serverErrors,
    transactions: state.transactions,
    failedTransactions: state.failedTransactions,
    averageTransactionMs: state.transactions ? Math.round(state.totalTransactionMs / state.transactions) : 0,
    maxTransactionMs: Math.round(state.maxTransactionMs),
    idleConnectionErrors: state.idleConnectionErrors,
  };
}
