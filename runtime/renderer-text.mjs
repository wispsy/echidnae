// Select the patterns used by the pinned renderer before running any match.
const end = String.raw`(?![\s\S])`;
const ansiSgr = String.raw`\u001b\[[0-9;]*m`;
const escapedAnsi = String.raw`(?<!\\)(?:\\u001[bB]|\\x1[bB]|\\033)(?=\[[0-9;]*m)`;
const colorOpen = String.raw`(bg_-?[0-9]+|[A-Za-z_][A-Za-z_0-9]*|-?[0-9]+)\(`;
const searchable = new Set([ansiSgr, escapedAnsi, '[1-9][0-9]{0,18}']);
const patterns = new Map([
  [ansiSgr, ansiSgr],
  [escapedAnsi, escapedAnsi],
  [colorOpen, colorOpen],
  [String.raw`-?[0-9]+\Z`, `-?[0-9]+${end}`],
  [String.raw`[A-Za-z_:][A-Za-z0-9_.:-]*\Z`, `[A-Za-z_:][A-Za-z0-9_.:-]*${end}`],
  [String.raw`[A-Za-z0-9.:[\]-]+`, String.raw`[A-Za-z0-9.:[\]-]+`],
  [String.raw`[a-zA-Z][a-zA-Z0-9_-]*\Z`, `[a-zA-Z][a-zA-Z0-9_-]*${end}`],
  [String.raw`(?:aria|data)-[a-z][a-z0-9_.-]*\Z`, `(?:aria|data)-[a-z][a-z0-9_.-]*${end}`],
  [String.raw`[A-Za-z][A-Za-z0-9_-]{0,63}\Z`, `[A-Za-z][A-Za-z0-9_-]{0,63}${end}`],
  ["[A-Za-z][A-Za-z0-9_-]{0,63}", "[A-Za-z][A-Za-z0-9_-]{0,63}"],
  ["[1-9][0-9]{0,18}", "[1-9][0-9]{0,18}"],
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

// Only patterns with a fixed prefix or a bounded repeat run unanchored.
export const allowsRendererSearch = pattern => !patterns.has(pattern) || searchable.has(pattern);

export function rendererMatch(pattern, text, start, mode) {
  const input = Array.from(text);
  if (start > input.length) return null;
  const source = rendererPattern(pattern);
  if (source === null) return null;
  const matcher = new RegExp(mode === 'fullmatch' ? `(?:${source})${end}` : source, mode === 'search' ? 'gu' : 'uy');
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

const urlControls = /^[\u0000-\u0020]+/u;
const trailingUrlControls = /[\u0000-\u0020]+$/u;
const urlWhitespace = /[\t\r\n]/gu;

function splitAt(text, delimiter) {
  const index = text.indexOf(delimiter);
  return index < 0 ? [text, null] : [text.slice(0, index), text.slice(index + delimiter.length)];
}

export function rendererUrlSplit(input, defaultScheme, allowFragments, fail) {
  let path = input.replace(urlControls, '').replace(urlWhitespace, '');
  let scheme = defaultScheme.replace(urlControls, '').replace(trailingUrlControls, '').replace(urlWhitespace, '');
  let netloc = '', fragment = '', query = '';
  const schemePrefix = /^[a-zA-Z][a-zA-Z0-9+.-]*:/u.exec(path);
  if (schemePrefix) {
    scheme = schemePrefix[0].slice(0, -1).toLowerCase();
    path = path.slice(schemePrefix[0].length);
  }
  if (path.startsWith('//')) {
    const end = path.slice(2).search(/[/?#]/u);
    netloc = end < 0 ? path.slice(2) : path.slice(2, end + 2);
    path = end < 0 ? '' : path.slice(end + 2);
    if (netloc.includes('[') !== netloc.includes(']')) fail('Invalid IPv6 URL');
    if (netloc.includes('[')) {
      const hostAndPort = netloc.slice(netloc.lastIndexOf('@') + 1);
      const bracketed = /^\[([^\]]*)\](:.*)?$/u.exec(hostAndPort);
      if (!bracketed) fail('Invalid IPv6 URL');
      const literal = bracketed[1];
      if (/^v/iu.test(literal)) {
        if (!/^v[0-9a-f]+\..+$/iu.test(literal)) fail('IPvFuture address is invalid');
      } else {
        if (/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/u.test(literal) && literal.split('.').every(part => Number(part) <= 255 && String(Number(part)) === part))
          fail('An IPv4 address cannot be in brackets');
        const [address, zone] = splitAt(literal, '%');
        if (!address || zone === '' || zone?.includes('%')) fail(`'${literal}' does not appear to be an IPv4 or IPv6 address`);
        try { new URL(`http://[${address}]/`); }
        catch { fail(`'${literal}' does not appear to be an IPv4 or IPv6 address`); }
      }
    }
    const stripped = netloc.replace(/[@:#?]/gu, ''), normalized = stripped.normalize('NFKC');
    if (normalized !== stripped && /[/#?@:]/u.test(normalized))
      fail(`netloc '${netloc}' contains invalid characters under NFKC normalization`);
  }
  if (allowFragments) [path, fragment] = splitAt(path, '#');
  [path, query] = splitAt(path, '?');
  return [scheme, netloc, path, query ?? '', fragment ?? ''];
}

export function rendererUrlHostInfo(netloc) {
  const at = netloc.lastIndexOf('@');
  const [username, password] = at < 0 ? [null, null] : splitAt(netloc.slice(0, at), ':');
  const hostAndPort = netloc.slice(at + 1);
  const bracket = hostAndPort.indexOf(']');
  const [host, port] = hostAndPort.startsWith('[') && bracket >= 0
    ? [hostAndPort.slice(1, bracket), splitAt(hostAndPort.slice(bracket + 1), ':')[1]]
    : splitAt(hostAndPort, ':');
  const [address, zone] = splitAt(host, '%');
  const hostname = host ? address.toLowerCase() + (zone === null ? '' : '%' + zone) : null;
  return [username, password, hostname, port || null];
}
