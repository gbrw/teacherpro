import {describe, expect, it} from 'vitest';
import {clientAddress} from '@/lib/client-address';

const req = (headers: Record<string, string>) => new Request('https://example.test/api', {headers});
describe('clientAddress', () => {
  it('on Vercel uses the header Vercel sets', () => {
    expect(clientAddress(req({'x-vercel-forwarded-for': '5.6.7.8', 'x-forwarded-for': '1.1.1.1'}), {VERCEL: '1'})).toBe(
      '5.6.7.8'
    );
    expect(clientAddress(req({}), {VERCEL: '1'})).toBe('unknown');
  });
  it('elsewhere every visitor shares one bucket unless a trusted header is named', () => {
    expect(clientAddress(req({'x-forwarded-for': '1.1.1.1'}), {})).toBe('local');
  });
  it('uses the first value of the named header, whatever its case', () => {
    expect(clientAddress(req({'x-real-ip': '9.9.9.9, 10.0.0.1'}), {TRUSTED_IP_HEADER: ' X-Real-IP '})).toBe('9.9.9.9');
    expect(clientAddress(req({}), {TRUSTED_IP_HEADER: 'cf-connecting-ip'})).toBe('unknown');
  });
  it('never reads a header that was not named', () => {
    expect(clientAddress(req({'x-forwarded-for': '1.1.1.1'}), {TRUSTED_IP_HEADER: 'x-real-ip'})).toBe('unknown');
  });
});
