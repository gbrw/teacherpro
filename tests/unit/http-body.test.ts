import {it, expect} from 'vitest';
import {readJson, InvalidBody} from '../../src/lib/http-body';
const request = (body: string, type = 'application/json') =>
  new Request('http://localhost/api', {method: 'POST', headers: {'Content-Type': type}, body});
it('bounded body accepts JSON without altering Arabic', async () => {
  expect(await readJson(request('{"name":"مدرس"}'), 100)).toEqual({name: 'مدرس'});
});
it('rejects invalid JSON and non-JSON requests', async () => {
  await expect(readJson(request('{'), 100)).rejects.toBeInstanceOf(InvalidBody);
  await expect(readJson(request('{}', 'text/plain'), 100)).rejects.toBeInstanceOf(InvalidBody);
});
it('limits bytes rather than character count', async () => {
  await expect(readJson(request('{"x":"مدرس"}'), 14)).rejects.toBeInstanceOf(InvalidBody);
});
