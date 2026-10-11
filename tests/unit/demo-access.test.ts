import {it, expect} from 'vitest';
import {allowLocalDemo} from '../../src/domain/demo-access';
it('requires an explicit local flag and local origin', () => {
  expect(allowLocalDemo('true', 'http://localhost:3000', 'localhost:3000', false)).toBe(true);
  expect(allowLocalDemo(undefined, 'http://localhost:3000', 'localhost:3000', false)).toBe(false);
});
it('rejects hosted deployments and remote request hosts', () => {
  expect(allowLocalDemo('true', 'http://localhost:3000', 'localhost:3000', true)).toBe(false);
  expect(allowLocalDemo('true', 'http://localhost:3000', 'teacherpro.example', false)).toBe(false);
  expect(allowLocalDemo('true', 'https://teacherpro.example', 'localhost:3000', false)).toBe(false);
});
