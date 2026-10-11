export class InvalidBody extends Error {}
export async function readBytes(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  timeoutMs = 10000
): Promise<Uint8Array> {
  if (!body || !Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new InvalidBody();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new InvalidBody()), timeoutMs);
  });
  try {
    while (true) {
      const {done, value} = await Promise.race([reader.read(), deadline]);
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new InvalidBody();
      chunks.push(value);
    }
    const result = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return result;
  } catch {
    void reader.cancel().catch(() => {});
    throw new InvalidBody();
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
}
export async function readJson(request: Request, maxBytes: number): Promise<unknown> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' || !request.body)
    throw new InvalidBody();
  const bytes = await readBytes(request.body, maxBytes);
  try {
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
  } catch {
    throw new InvalidBody();
  }
}
