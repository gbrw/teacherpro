vi.mock('server-only', () => ({}));
vi.mock('@/server/config', () => ({config: () => ({DATABASE_URL: 'postgres://u:p@db.invalid/x'})}));
vi.mock('@/server/monitoring', () => ({recordTransaction: vi.fn(), recordIdleConnectionError: vi.fn()}));
const pg = vi.hoisted(() => {
  const pools: {max: number; release: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn>}[] = [];
  class Pool {
    release = vi.fn();
    end = vi.fn(async () => {});
    max: number;
    constructor(options: {max: number}) {
      this.max = options.max;
      pools.push(this);
    }
    on() {}
    async connect() {
      return {release: this.release};
    }
  }
  return {pools, Pool};
});
vi.mock('pg', () => ({Pool: pg.Pool}));
import {afterEach, describe, expect, it, vi} from 'vitest';
import {connect} from '@/server/db';

afterEach(() => vi.unstubAllGlobals());

describe('database connections', () => {
  it('reuses one shared pool outside Cloudflare Workers', async () => {
    const first = await connect();
    await first.done();
    const second = await connect();
    await second.done(true);
    expect(pg.pools).toHaveLength(1);
    expect(pg.pools[0].max).toBe(5);
    expect(pg.pools[0].release.mock.calls).toEqual([[false], [true]]);
    expect(pg.pools[0].end).not.toHaveBeenCalled();
  });

  it('opens and closes a connection for each call on Cloudflare Workers', async () => {
    vi.stubGlobal('navigator', {userAgent: 'Cloudflare-Workers'});
    const before = pg.pools.length;
    const first = await connect();
    await first.done();
    const second = await connect();
    await second.done(true);
    const own = pg.pools.slice(before);
    expect(own).toHaveLength(2);
    expect(own.map(p => p.max)).toEqual([1, 1]);
    expect(own.map(p => p.release.mock.calls)).toEqual([[[false]], [[true]]]);
    expect(own.every(p => p.end.mock.calls.length === 1)).toBe(true);
  });
});
