"""JSON output for bounded records in the selected offline profile."""


def _quote(text):
    escaped = ['"']
    replacements = {'"': '\\"', '\\': '\\\\', '\b': '\\b', '\f': '\\f',
                    '\n': '\\n', '\r': '\\r', '\t': '\\t'}
    for char in text:
        if char in replacements:
            escaped.append(replacements[char])
        elif ord(char) < 32:
            escaped.append('\\u' + format(ord(char), '04x'))
        else:
            escaped.append(char)
    escaped.append('"')
    return ''.join(escaped)


def _encode(value, depth):
    if depth > 32:
        raise ValueError('JSON record exceeds its nesting limit')
    if value is None:
        return 'null'
    if type(value) is bool:
        return 'true' if value else 'false'
    if type(value) is int:
        return str(value)
    if type(value) is str:
        return _quote(value)
    if type(value) is dict:
        parts = []
        for key, item in value.items():
            if type(key) is not str:
                raise TypeError('JSON record keys must be strings')
            parts.append(_quote(key) + ':' + _encode(item, depth + 1))
        return '{' + ','.join(parts) + '}'
    if type(value) is tuple or type(value) is list:
        return '[' + ','.join(_encode(item, depth + 1) for item in value) + ']'
    raise TypeError('JSON value is outside the selected record profile')


def dumps(value, *, ensure_ascii=True, allow_nan=True, separators=None):
    if ensure_ascii is not False or allow_nan is not False or separators != (',', ':'):
        raise NotImplementedError('The selected record profile requires compact UTF-8 JSON')
    return _encode(value, 0)
