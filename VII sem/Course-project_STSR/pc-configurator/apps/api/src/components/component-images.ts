/** Different Onliner preview sizes reference the same source photograph. */
export function imageKey(value: string): string {
  try {
    const url = new URL(value);
    if (url.hostname === 'imgproxy.onliner.by') {
      const encoded = url.pathname.match(/\/f:[^/]+\/(.+)$/)?.[1];
      if (encoded) {
        const source = Buffer.from(encoded.replace(/\//g, ''), 'base64url').toString('utf8');
        if (/^https?:\/\/content\.onliner\.by\//i.test(source)) return source;
      }
    }
    return value;
  } catch { return value; }
}

export function parseImageUrls(value: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(value ?? 'null');
    return Array.isArray(parsed) ? parsed.filter((url): url is string => typeof url === 'string' && /^https?:\/\//i.test(url)) : [];
  } catch { return []; }
}

export function mergeImageUrls(...groups: (string | null | undefined)[][]): string[] {
  const seen = new Set<string>();
  return groups.flat().filter((url): url is string => {
    if (!url || !/^https?:\/\//i.test(url)) return false;
    const key = imageKey(url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 12);
}
