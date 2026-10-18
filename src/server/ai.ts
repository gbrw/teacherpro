import 'server-only';
import {AcademicError} from '@/domain/academic';

// The AI providers, tried in turn. Each environment variable may hold several keys separated by commas (or spaces);
// when a key is busy (its free quota used up), refused or down, the next key is tried, then the next provider.
//   GEMINI_API_KEY      Google Gemini (documents, images and the assistant).        GEMINI_MODEL optional.
//   OPENROUTER_API_KEY  OpenRouter's free models (documents, images and the assistant). OPENROUTER_MODEL optional.
//   GROQ_API_KEY        Groq (very fast; text only: the assistant and Word files).   GROQ_MODEL optional.
//   AI_EXTRA_URL + AI_EXTRA_API_KEY + AI_EXTRA_MODEL   any OpenAI-compatible service (Agent Router, DeepSeek…),
//                       asked first; text and images. AI_EXTRA_MODEL may list several models, tried in order.
export class AiUnavailable extends Error {}
const keys = (name: string) =>
  (process.env[name] ?? '')
    .split(/[\s,]+/)
    .map(k => k.trim())
    .filter(Boolean);
const extraReady = () => !!(process.env.AI_EXTRA_URL && process.env.AI_EXTRA_MODEL && keys('AI_EXTRA_API_KEY').length);
export const aiConfigured = () =>
  !!(keys('GEMINI_API_KEY').length || keys('OPENROUTER_API_KEY').length || keys('GROQ_API_KEY').length || extraReady());
// What the configured providers are (names only, never keys): shown in the admin's monitoring if needed.
export const aiProviders = () =>
  [
    ['Gemini', keys('GEMINI_API_KEY').length],
    ['OpenRouter', keys('OPENROUTER_API_KEY').length],
    ['Groq', keys('GROQ_API_KEY').length],
    ['OpenAI-compatible', extraReady() ? keys('AI_EXTRA_API_KEY').length : 0],
  ].filter(([, n]) => Number(n) > 0) as [string, number][];

export const systemPrompt =
  'أنت مساعد تعليمي لمدرّسي المدارس العراقية داخل منصة «مسار». أجب دائمًا بالعربية، بتنسيق بسيط (عناوين قصيرة وقوائم)، ودون مقدمات طويلة. لا تستخدم جداول Markdown ولا رموز LaTeX؛ اكتب المعادلات بشكل نصي بسيط.';
const log = (provider: string, reason: string) =>
  console.error(JSON.stringify({event: 'ai_provider_failed', provider, reason}));
// Remembers whether any key was busy, so the teacher hears "busy, try shortly" rather than "unavailable".
class Attempt {
  busy = false;
  fail(provider: string, status: number | string) {
    if (status === 429) this.busy = true;
    log(provider, String(status));
  }
  error() {
    return new AiUnavailable(this.busy ? 'AI_BUSY' : 'AI_UNAVAILABLE');
  }
}
const post = (url: string, headers: Record<string, string>, body: unknown, timeout: number) =>
  fetch(url, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', ...headers},
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  }).catch(() => null);

// ---- Google Gemini ---------------------------------------------------------------------------------------------------
export type GeminiPart = {text: string} | {inline_data: {mime_type: string; data: string}};
export async function gemini(
  file: GeminiPart | null,
  prompt: string,
  options: {system?: string; json?: boolean; quick?: boolean} = {}
) {
  // Quick requests (the assistant's short plans) use the light models without "thinking", which answer in a second or
  // two; documents keep the stronger default models.
  const list = options.quick
    ? ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-flash-lite-latest']
    : [process.env.GEMINI_MODEL?.trim(), 'gemini-flash-latest', 'gemini-2.5-flash'];
  const models = list.filter((m, i, all): m is string => !!m && all.indexOf(m) === i);
  const attempt = new Attempt();
  for (const key of keys('GEMINI_API_KEY')) {
    for (const model of models) {
      const response = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {'x-goog-api-key': key},
        {
          systemInstruction: {parts: [{text: options.system ?? systemPrompt}]},
          contents: [{role: 'user', parts: file ? [file, {text: prompt}] : [{text: prompt}]}],
          generationConfig: {
            maxOutputTokens: options.quick ? 1200 : 4000,
            ...(options.json ? {responseMimeType: 'application/json'} : {}),
            ...(options.quick ? {temperature: 0, thinkingConfig: {thinkingBudget: 0}} : {}),
          },
        },
        options.quick ? 20_000 : 55_000
      );
      if (!response) {
        attempt.fail('gemini', 'network');
        break;
      }
      // An unknown model name (or, for quick requests, a model that refuses the settings): try the next model.
      if (response.status === 404 || (options.quick && response.status === 400)) continue;
      if (!response.ok) {
        // Busy, refused or down: the next key.
        attempt.fail('gemini', response.status);
        break;
      }
      const body = (await response.json()) as {candidates?: {content?: {parts?: {text?: string}[]}}[]};
      const answer = body.candidates?.[0]?.content?.parts
        ?.map(p => p.text ?? '')
        .join('')
        .trim();
      if (!answer) throw new AcademicError('AI_REFUSED');
      return answer;
    }
  }
  throw attempt.error();
}

// ---- OpenRouter (free models) ----------------------------------------------------------------------------------------
// The first model reads images and text; if it is busy or down, OpenRouter moves on to the next one in the list within
// the same request. PDFs are read by OpenRouter's free text parser, so a scanned PDF without text may get a weak answer.
export type OpenRouterPart =
  | {type: 'text'; text: string}
  | {type: 'image_url'; image_url: {url: string}}
  | {type: 'file'; file: {filename: string; file_data: string}};
export type ChatMessage = {role: 'system' | 'user'; content: string | OpenRouterPart[]};
const freeModels = ['google/gemma-4-31b-it:free', 'thinkingmachines/inkling:free', 'openrouter/free'];
export async function openRouter(messages: ChatMessage[], timeout = 55_000) {
  const configured = process.env.OPENROUTER_MODEL?.trim();
  const attempt = new Attempt();
  for (const key of keys('OPENROUTER_API_KEY')) {
    const response = await post(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        Authorization: `Bearer ${key}`,
        'HTTP-Referer': process.env.APP_URL ?? 'https://masar-wine.vercel.app',
        'X-Title': 'Masar',
      },
      {
        models: configured ? [configured, ...freeModels.filter(m => m !== configured)] : freeModels,
        messages,
        max_tokens: 4000,
        plugins: [{id: 'file-parser', pdf: {engine: 'pdf-text'}}],
      },
      timeout
    );
    if (!response?.ok) {
      attempt.fail('openrouter', response?.status ?? 'network');
      continue;
    }
    const answer = await chatAnswer(response);
    if (answer === null) {
      attempt.fail('openrouter', 'not-json');
      continue;
    }
    if (answer) return answer;
    throw new AcademicError('AI_REFUSED');
  }
  throw attempt.error();
}
// null when the reply is not JSON at all (a captcha or error page from a service that blocks servers).
const chatAnswer = async (response: Response) => {
  try {
    const body = (await response.json()) as {choices?: {message?: {content?: string | null}}[]};
    return body.choices?.[0]?.message?.content?.trim() ?? '';
  } catch {
    return null;
  }
};

// ---- OpenAI-compatible text services (Groq, and one extra of the owner's choice) -------------------------------------
type TextMessage = {
  role: 'system' | 'user';
  content: string | ({type: 'text'; text: string} | {type: 'image_url'; image_url: {url: string}})[];
};
// Several models may be listed (comma-separated): an unknown or refused model passes to the next model; a busy,
// refused or failing key passes to the next key.
async function openAiText(
  name: string,
  url: string,
  keyList: string[],
  models: string[],
  messages: TextMessage[],
  options: {json?: boolean; timeout: number}
) {
  const attempt = new Attempt();
  for (const key of keyList)
    for (const model of models) {
      const response = await post(
        `${url.replace(/\/$/, '')}/chat/completions`,
        {Authorization: `Bearer ${key}`},
        {
          model,
          messages,
          temperature: 0,
          max_tokens: options.json ? 1200 : 4000,
          ...(options.json ? {response_format: {type: 'json_object'}} : {}),
        },
        options.timeout
      );
      if (response && [400, 404, 422].includes(response.status)) {
        attempt.fail(`${name}:${model}`, response.status);
        continue;
      }
      if (!response?.ok) {
        attempt.fail(name, response?.status ?? 'network');
        break;
      }
      const answer = await chatAnswer(response);
      if (answer === null) {
        attempt.fail(name, 'not-json');
        break;
      }
      if (answer) return answer;
      throw new AcademicError('AI_REFUSED');
    }
  throw attempt.error();
}
const groq = (messages: TextMessage[], options: {json?: boolean; timeout: number}) =>
  openAiText(
    'groq',
    'https://api.groq.com/openai/v1',
    keys('GROQ_API_KEY'),
    [process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile'],
    messages,
    options
  );
// The owner's own service (for example Agent Router): its models in the order listed in AI_EXTRA_MODEL.
const extra = (messages: TextMessage[], options: {json?: boolean; timeout: number}) =>
  openAiText('extra', process.env.AI_EXTRA_URL!, keys('AI_EXTRA_API_KEY'), keys('AI_EXTRA_MODEL'), messages, options);

// Tries each configured provider in order and returns the first answer.
async function firstAnswer(steps: [boolean, () => Promise<string>][]) {
  let last: unknown = new AiUnavailable('AI_UNAVAILABLE');
  let busy = false;
  for (const [ready, run] of steps) {
    if (!ready) continue;
    try {
      return await run();
    } catch (e) {
      if (e instanceof AiUnavailable && e.message === 'AI_BUSY') busy = true;
      last = e;
    }
  }
  if (last instanceof AiUnavailable) throw new AiUnavailable(busy ? 'AI_BUSY' : last.message);
  throw last;
}
// A text-only request for the assistant of «اسأل مسار»: the fastest providers first. The caller validates the answer.
export function generateText(system: string, prompt: string, json = false) {
  const messages = [
    {role: 'system' as const, content: system},
    {role: 'user' as const, content: prompt},
  ];
  // The owner's own (paid) service first, then the fast free ones.
  return firstAnswer([
    [extraReady(), () => extra(messages, {json, timeout: 20_000})],
    [keys('GROQ_API_KEY').length > 0, () => groq(messages, {json, timeout: 15_000})],
    [keys('GEMINI_API_KEY').length > 0, () => gemini(null, prompt, {system, json, quick: true})],
    [keys('OPENROUTER_API_KEY').length > 0, () => openRouter(messages, 25_000)],
  ]);
}
// A question about a teacher's file: Gemini and OpenRouter read PDF and images; a Word file (already text) can also be
// answered by the text-only providers.
export function answerDocument(input: {text: string; mime: string; data64: string; prompt: string}) {
  const {text, mime, data64, prompt} = input;
  let content: OpenRouterPart;
  if (mime === 'application/pdf')
    content = {type: 'file', file: {filename: 'file.pdf', file_data: `data:application/pdf;base64,${data64}`}};
  else if (mime.startsWith('image/')) content = {type: 'image_url', image_url: {url: `data:${mime};base64,${data64}`}};
  else content = {type: 'text', text};
  const textMessages = [
    {role: 'system' as const, content: systemPrompt},
    {role: 'user' as const, content: `${text}\n\n${prompt}`},
  ];
  // The owner's own service reads Word text and images (OpenAI image format); PDF goes to Gemini or OpenRouter.
  const image = mime.startsWith('image/');
  return firstAnswer([
    [
      extraReady() && (!!text || image),
      () =>
        extra(
          text
            ? textMessages
            : [
                {role: 'system', content: systemPrompt},
                {
                  role: 'user',
                  content: [
                    {type: 'image_url', image_url: {url: `data:${mime};base64,${data64}`}},
                    {type: 'text', text: prompt},
                  ],
                },
              ],
          {timeout: 50_000}
        ),
    ],
    [
      keys('GEMINI_API_KEY').length > 0,
      () => gemini(text ? {text} : {inline_data: {mime_type: mime, data: data64}}, prompt),
    ],
    [
      keys('OPENROUTER_API_KEY').length > 0,
      () =>
        openRouter([
          {role: 'system', content: systemPrompt},
          {role: 'user', content: [content, {type: 'text', text: prompt}]},
        ]),
    ],
    [!!text && keys('GROQ_API_KEY').length > 0, () => groq(textMessages, {timeout: 45_000})],
  ]);
}
