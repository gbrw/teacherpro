vi.mock('server-only', () => ({}));
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {aiConfigured, aiProviders, generateText} from '@/server/ai';

const env = [
  'GEMINI_API_KEY',
  'OPENROUTER_API_KEY',
  'GROQ_API_KEY',
  'AI_EXTRA_URL',
  'AI_EXTRA_API_KEY',
  'AI_EXTRA_MODEL',
];
const saved: Record<string, string | undefined> = {};
type Call = {url: string; key: string};
let calls: Call[] = [];
// A fake network: `answer(url, key)` gives the status for each call (200 answers with a plan).
function network(answer: (url: string, key: string) => number) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const h = init.headers as Record<string, string>;
      const key = h['x-goog-api-key'] ?? h.Authorization?.replace('Bearer ', '') ?? '';
      calls.push({url, key});
      const status = answer(url, key);
      const body = url.includes('googleapis')
        ? {candidates: [{content: {parts: [{text: '{"kind":"help","answer":"ok"}'}]}}]}
        : {choices: [{message: {content: '{"kind":"help","answer":"ok"}'}}]};
      return new Response(JSON.stringify(body), {status});
    })
  );
}
beforeEach(() => {
  for (const k of env) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  calls = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  for (const k of env)
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe('several AI keys and providers', () => {
  it('nothing configured means no AI', () => {
    expect(aiConfigured()).toBe(false);
    process.env.AI_EXTRA_API_KEY = 'x';
    expect(aiConfigured()).toBe(false);
    process.env.AI_EXTRA_URL = 'https://api.example.com/v1';
    process.env.AI_EXTRA_MODEL = 'model';
    expect(aiConfigured()).toBe(true);
  });
  it('a busy Gemini key passes to the next key', async () => {
    process.env.GEMINI_API_KEY = 'g1, g2';
    network((_, key) => (key === 'g1' ? 429 : 200));
    expect(await generateText('s', 'q', true)).toContain('help');
    expect(calls.map(c => c.key)).toEqual(['g1', 'g2']);
  });
  it('Groq is asked first; when every Groq key fails, Gemini answers', async () => {
    process.env.GROQ_API_KEY = 'q1 q2';
    process.env.GEMINI_API_KEY = 'g1';
    network(url => (url.includes('groq') ? 500 : 200));
    expect(await generateText('s', 'q', true)).toContain('help');
    expect(calls.map(c => c.key)).toEqual(['q1', 'q2', 'g1']);
  });
  it('when all keys are busy the teacher hears «busy»', async () => {
    process.env.GEMINI_API_KEY = 'g1,g2';
    process.env.OPENROUTER_API_KEY = 'o1';
    network(() => 429);
    await expect(generateText('s', 'q', true)).rejects.toThrow('AI_BUSY');
  });
  it('lists providers by name and number of keys, never the keys', () => {
    process.env.GEMINI_API_KEY = 'secret1,secret2';
    process.env.GROQ_API_KEY = 'secret3';
    expect(aiProviders()).toEqual([
      ['Gemini', 2],
      ['Groq', 1],
    ]);
    expect(JSON.stringify(aiProviders())).not.toContain('secret');
  });
});
describe('the owner’s own service (for example Agent Router)', () => {
  const ok = (content = '{"kind":"help","answer":"ok"}') =>
    new Response(JSON.stringify({choices: [{message: {content}}]}), {status: 200});
  beforeEach(() => {
    process.env.AI_EXTRA_URL = 'https://router.example.com/v1';
    process.env.AI_EXTRA_API_KEY = 'e1';
    process.env.AI_EXTRA_MODEL = 'model-a, model-b';
  });
  it('is asked before the free providers, and an unknown model passes to the next model', async () => {
    process.env.GEMINI_API_KEY = 'g1';
    const models: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const model = JSON.parse(String(init.body)).model;
        models.push(model ?? 'gemini');
        return model === 'model-a' ? new Response('{}', {status: 404}) : ok();
      })
    );
    expect(await generateText('s', 'q', true)).toContain('help');
    expect(models).toEqual(['model-a', 'model-b']);
  });
  it('a web page instead of JSON (a server block) counts as a failure; the next provider answers', async () => {
    process.env.OPENROUTER_API_KEY = 'o1';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('router.example.com')
          ? new Response('<html>captcha</html>', {status: 200, headers: {'Content-Type': 'text/html'}})
          : ok()
      )
    );
    expect(await generateText('s', 'q', true)).toContain('help');
  });
});
