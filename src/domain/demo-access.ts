export function allowLocalDemo(flag: string | undefined, appUrl: string | undefined, host: string, hosted: boolean) {
  if (flag !== 'true' || hosted || !appUrl) return false;
  try {
    const local = new Set(['localhost', '127.0.0.1', '[::1]']);
    return local.has(new URL(appUrl).hostname) && local.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}
