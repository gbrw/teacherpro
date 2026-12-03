vi.mock('server-only', () => ({}));
vi.mock('@/server/config', () => ({config: () => ({DATABASE_URL: 'postgres://u:p@db.invalid/x'})}));
const cf = vi.hoisted(() => ({env: {} as Record<string, unknown>}));
vi.mock('@opennextjs/cloudflare', () => ({getCloudflareContext: () => ({env: cf.env})}));
vi.mock('@/server/monitoring', () => ({recordTransaction: vi.fn(), recordIdleConnectionError: vi.fn()}));
const pg = vi.hoisted(() => {
  const pools: {
    max: number;
    connectionString: string;
    release: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
  }[] = [];
  class Pool {
    release = vi.fn();
    end = vi.fn(async () => {});
    max: number;
    connectionString: string;
    constructor(options: {max: number; connectionString: string}) {
      this.max = options.max;
      this.connectionString = options.connectionString;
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
    expect(pg.pools[0].connectionString).toBe('postgres://u:p@db.invalid/x');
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

  it('uses the Hyperdrive binding on Cloudflare Workers when it is present', async () => {
    vi.stubGlobal('navigator', {userAgent: 'Cloudflare-Workers'});
    cf.env = {HYPERDRIVE: {connectionString: 'postgres://hd.invalid/x'}};
    const before = pg.pools.length;
    const call = await connect();
    await call.done();
    expect(pg.pools.slice(before).map(p => p.connectionString)).toEqual(['postgres://hd.invalid/x']);
    cf.env = {};
  });
});
