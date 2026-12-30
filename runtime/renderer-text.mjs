// Select the patterns used by the pinned renderer before running any match.
const end = String.raw`(?![\s\S])`;
const patterns = new Map([
  [String.raw`[a-zA-Z][a-zA-Z0-9_-]*\Z`, `[a-zA-Z][a-zA-Z0-9_-]*${end}`],
  [String.raw`(?:aria|data)-[a-z][a-z0-9_.-]*\Z`, `(?:aria|data)-[a-z][a-z0-9_.-]*${end}`],
  [String.raw`[A-Za-z][A-Za-z0-9_-]{0,63}\Z`, `[A-Za-z][A-Za-z0-9_-]{0,63}${end}`],
  [String.raw`[A-Za-z0-9][A-Za-z0-9._-]{0,127}\Z`, `[A-Za-z0-9][A-Za-z0-9._-]{0,127}${end}`],
  [String.raw`/[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*\Z`, `/[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*${end}`],
]);

export function rendererPattern(pattern) {
  if (patterns.has(pattern)) return patterns.get(pattern);
  const marker = String.raw`(\d+)z`;
  const prefix = pattern.slice(0, -marker.length);
  return prefix.length === 36 && /^sui[0-9a-f]{32}x$/u.test(prefix) && pattern.endsWith(marker)
    ? prefix + String.raw`(\p{Decimal_Number}+)z` : null;
}

export const isRendererAllowlist = pattern => patterns.has(pattern);

export function rendererMatch(pattern, text, start, full) {
  const input = Array.from(text);
  if (start > input.length) return null;
  const source = rendererPattern(pattern);
  if (source === null) return null;
  const matcher = new RegExp(full ? `^(?:${source})${end}` : source, 'gu');
  matcher.lastIndex = input.slice(0, start).join('').length;
  const match = matcher.exec(text);
  if (match === null) return null;
  const offset = Array.from(text.slice(0, match.index)).length;
  return [offset, offset + Array.from(match[0]).length, Array.from(match)];
}
