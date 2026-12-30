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

const entities = new Map([
  ['amp', '&'], ['AMP', '&'], ['lt', '<'], ['LT', '<'], ['gt', '>'], ['GT', '>'],
  ['quot', '"'], ['QUOT', '"'], ['nbsp', '\u00a0'], ['copy', '©'],
]);
const terminatedEntities = new Map([['apos', "'"], ['colon', ':'], ['Tab', '\t'], ['NewLine', '\n']]);
const numericRemap = Array.from('€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ');
const reference = /&(?:#(?:[xX][0-9a-fA-F]+|[0-9]+);?|[a-zA-Z][a-zA-Z0-9]{0,31};?)/gu;

function characterReferences(text) {
  return text.replace(reference, item => {
    let name = item.slice(1);
    const terminated = name.endsWith(';');
    if (terminated) name = name.slice(0, -1);
    if (name[0] !== '#') {
      if (terminated && terminatedEntities.has(name)) return terminatedEntities.get(name);
      for (let size = name.length; size > 0; size--) {
        const part = name.slice(0, size);
        if (entities.has(part)) return entities.get(part) + (size === name.length ? '' : name.slice(size) + (terminated ? ';' : ''));
      }
      return item;
    }
    const hex = name[1] === 'x' || name[1] === 'X';
    const point = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!point || point > 0x10ffff || point >= 0xd800 && point <= 0xdfff) return '\ufffd';
    if (point >= 0x80 && point <= 0x9f) return numericRemap[point - 0x80];
    if (point <= 0x08 || point === 0x0b || point >= 0x0e && point <= 0x1f || point === 0x7f ||
        point >= 0xfdd0 && point <= 0xfdef || (point & 0xffff) >= 0xfffe) return '';
    return String.fromCodePoint(point);
  });
}

export function rendererHtmlToken(text, final) {
  // One token per call accounts for callbacks in the interpreter's ordinary
  // execution path. A zero-length result leaves an incomplete token buffered.
  const token = (end, kind, value = '', attributes = []) => [end, kind, value, attributes];
  if (!text) return token(0, 'pending');
  const pending = () => final ? token(1, 'data', text[0]) : token(0, 'pending');
  if (text[0] !== '<') {
    let end = text.indexOf('<');
    if (end < 0) {
      end = text.length;
      if (!final && /&[^;\s]{0,33}$/u.test(text)) return token(0, 'pending');
    }
    return token(end, 'data', characterReferences(text.slice(0, end)));
  }
  if (text.startsWith('<!--')) {
    const close = /--\s*>/u.exec(text.slice(4));
    return close ? token(4 + close.index + close[0].length, 'comment', text.slice(4, 4 + close.index)) : pending();
  }
  if (text.startsWith('<![')) {
    const close = /\]\s*\]\s*>/u.exec(text.slice(3));
    return close ? token(3 + close.index + close[0].length, 'unknown_decl', text.slice(3, 3 + close.index)) : pending();
  }
  if (text.startsWith('</')) {
    const close = /^<\/\s*([a-zA-Z][^\s/>]*)\s*>/u.exec(text);
    if (close) return token(close[0].length, 'endtag', close[1].toLowerCase());
    if (!text.includes('>')) return pending();
  }
  if (text.startsWith('<!') || text.startsWith('<?')) {
    const end = text.indexOf('>');
    if (end < 0) return pending();
    if (text[1] === '?') return token(end + 1, 'pi', text.slice(2, end));
    if (text.slice(0, 9).toLowerCase() === '<!doctype') return token(end + 1, 'decl', text.slice(2, end));
    return token(end + 1, 'comment', text.slice(2, end));
  }
  const opening = /^<([a-zA-Z][^\s/>]*)/u.exec(text);
  if (!opening) return text.length > 1 ? token(1, 'data', '<') : pending();
  const tag = opening[1].toLowerCase(), attrs = [];
  const whitespace = /\s*/uy, name = /[^\s/>=]+/uy;
  const value = /(?:"([^"]*)"|'([^']*)'|([^\s>]+))/uy;
  let index = opening[0].length;
  const skipSpace = () => { whitespace.lastIndex = index; whitespace.exec(text); index = whitespace.lastIndex; };
  while (index < text.length) {
    skipSpace();
    if (text.startsWith('/>', index)) return token(index + 2, 'startendtag', tag, attrs);
    if (text[index] === '>') return token(index + 1, 'starttag', tag, attrs);
    name.lastIndex = index;
    const attr = name.exec(text);
    if (!attr) break;
    index = name.lastIndex;
    skipSpace();
    let data = null;
    if (text[index] === '=') {
      index++;
      skipSpace();
      value.lastIndex = index;
      const item = value.exec(text);
      if (!item || (text[index] === '"' || text[index] === "'") && item[3] !== undefined) {
        if (text[index] === '>') data = '';
        else return pending();
      } else {
        index = value.lastIndex;
        data = characterReferences(item[1] ?? item[2] ?? item[3]);
      }
    }
    attrs.push([attr[0].toLowerCase(), data]);
  }
  return pending();
}
