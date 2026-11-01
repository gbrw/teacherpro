import {it, expect, vi, beforeEach} from 'vitest';
vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({query: vi.fn(), release: vi.fn(), connect: vi.fn(), on: vi.fn(), pool: vi.fn()}));
vi.mock('@/server/config', () => ({config: () => ({DATABASE_URL: 'postgresql://localhost/test'})}));
vi.mock('pg', () => ({
  Pool: class {
    constructor(options: unknown) {
      mocks.pool(options);
    }
    connect = mocks.connect;
    on = mocks.on;
  },
}));
import {transaction, database} from '@/server/db';
import {monitoringSnapshot, recordApiError} from '@/server/monitoring';
beforeEach(() => {
  mocks.query.mockReset();
  mocks.release.mockReset();
  mocks.connect.mockResolvedValue({query: mocks.query, release: mocks.release});
  mocks.query.mockResolvedValue({rows: [{safe: true}]});
});
it('sets transaction-local verified identity and commits before returning', async () => {
  expect(await transaction('actor', async () => 42)).toBe(42);
  expect(mocks.query.mock.calls.map(c => c[0])).toEqual([
    expect.stringContaining('current_user'),
    'BEGIN',
    expect.stringContaining("set_config('app.actor_id', $1, true)"),
    // An ended trial or paid period becomes FREE before the request runs (migration 0045).
    'SELECT private.subscription_lapse_mine()',
    'COMMIT',
  ]);
  expect(mocks.query.mock.calls[2][1]).toEqual(['actor']);
  expect(mocks.release).toHaveBeenCalledWith(false);
  expect(mocks.pool).toHaveBeenCalledWith(expect.objectContaining({max: 5}));
  expect(mocks.query.mock.calls[2][0]).toContain("set_config('statement_timeout', '10s', true)");
  expect(mocks.query.mock.calls[2][0]).toContain("set_config('lock_timeout', '3s', true)");
  expect(mocks.on).toHaveBeenCalledWith('error', expect.any(Function));
});
it('keeps the original failure and discards a connection when rollback fails', async () => {
  const original = new Error('original');
  mocks.query.mockImplementation(async (sql: string) => {
    if (sql === 'ROLLBACK') throw new Error('rollback');
    return {rows: [{safe: true}]};
  });
  await expect(
    transaction('actor', async () => {
      throw original;
    })
  ).rejects.toBe(original);
  expect(mocks.release).toHaveBeenCalledWith(true);
});
it('rejects unsafe database role before BEGIN or actor context', async () => {
  mocks.query.mockResolvedValue({rows: [{safe: false}]});
  await expect(transaction('actor', async () => 42)).rejects.toThrow('UNSAFE_DATABASE_ROLE');
  expect(mocks.query).toHaveBeenCalledTimes(1);
  expect(mocks.release).toHaveBeenCalledWith(true);
});
it('rolls back callback failures and releases a healthy connection', async () => {
  await expect(
    transaction('actor', async () => {
      throw new Error('failed');
    })
  ).rejects.toThrow('failed');
  expect(mocks.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(mocks.release).toHaveBeenCalledWith(false);
});
it('emits only safe correlation fields and retains bounded aggregate metrics', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const before = monitoringSnapshot();
  recordApiError(503, 'safe-request-id');
  expect(log).toHaveBeenCalledWith(JSON.stringify({event: 'api_failure', status: 503, requestId: 'safe-request-id'}));
  expect(monitoringSnapshot().serverErrors).toBe(before.serverErrors + 1);
  expect(monitoringSnapshot().scope).toBe('current_process');
  database();
  log.mockRestore();
});
