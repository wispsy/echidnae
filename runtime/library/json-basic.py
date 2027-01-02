"""JSON for bounded, owned Python values."""

__all__ = ['dumps', 'loads', 'JSONDecodeError']

_INF = float('inf')
_LITERALS = (
    ('null', None), ('true', True), ('false', False),
    ('NaN', float('nan')), ('Infinity', _INF), ('-Infinity', -_INF),
)
_ESCAPES = {'"': '"', '\\': '\\', '/': '/', 'b': '\b', 'f': '\f', 'n': '\n', 'r': '\r', 't': '\t'}


class JSONDecodeError(ValueError):
    def __init__(self, msg, doc, pos):
        line, start = 1, 0
        while True:
            newline = doc.find('\n', start, pos)
            if newline == -1:
                break
            line += 1
            start = newline + 1
        col = pos - start + 1
        ValueError.__init__(self, f'{msg}: line {line} column {col} (char {pos})')
        self.msg = msg
        self.doc = doc
        self.pos = pos
        self.lineno = line
        self.colno = col


def _atom(value, kind, allow_nan):
    if kind is str:
        return value
    if value is None:
        return 'null'
    if kind is bool:
        return 'true' if value else 'false'
    if kind is int:
        return str(value)
    if kind is float:
        if value != value:
            token = 'NaN'
        elif value == _INF:
            token = 'Infinity'
        elif value == -_INF:
            token = '-Infinity'
        else:
            return repr(value)
        if not allow_nan:
            raise ValueError('Out of range float values are not JSON compliant: ' + repr(value))
        return token
    return None


class _Encoder:
    def __init__(self, ensure_ascii, allow_nan, check_circular, skipkeys, sort_keys, separators):
        self.ensure_ascii = ensure_ascii
        self.allow_nan = allow_nan
        self.check_circular = check_circular
        self.skipkeys = skipkeys
        self.sort_keys = sort_keys
        self.item_separator, self.key_separator = separators
        self.active = []

    def encode(self, value, depth):
        kind = type(value)
        token = _atom(value, kind, self.allow_nan)
        if token is not None:
            return _json_basic_quote(token, self.ensure_ascii) if kind is str else token
        if kind is not dict and kind is not tuple and kind is not list:
            raise TypeError('Object of type ' + kind.__name__ + ' is not JSON serializable')
        if self.check_circular:
            for parent in self.active:
                if value is parent:
                    raise ValueError('Circular reference detected')
        if depth >= 32:
            raise RecursionError('JSON nesting exceeds the selected limit of 32')
        self.active.append(value)
        if kind is dict:
            result = self.object(value, depth)
        else:
            parts = []
            for item in value:
                parts.append(self.encode(item, depth + 1))
            result = '[' + self.item_separator.join(parts) + ']'
        self.active.pop()
        return result

    def object(self, value, depth):
        items = value.items()
        if self.sort_keys:
            items = sorted(items, key=lambda item: item[0])
        parts = []
        for key, item in items:
            kind = type(key)
            token = _atom(key, kind, self.allow_nan)
            if token is None:
                if self.skipkeys:
                    continue
                raise TypeError('keys must be str, int, float, bool or None, not ' + kind.__name__)
            quoted = _json_basic_quote(token, self.ensure_ascii)
            parts.append(quoted + self.key_separator + self.encode(item, depth + 1))
        return '{' + self.item_separator.join(parts) + '}'


def dumps(obj, *, skipkeys=False, ensure_ascii=True, check_circular=True,
          allow_nan=True, cls=None, indent=None, separators=None, default=None, sort_keys=False):
    if cls is not None or indent is not None or default is not None:
        raise NotImplementedError('Custom encoders, indentation and default callbacks are outside json-basic/1')
    if separators is None:
        separators = (', ', ': ')
    encoder = _Encoder(bool(ensure_ascii), allow_nan, check_circular, skipkeys, sort_keys, separators)
    return encoder.encode(obj, 0)


def _digit(text, index):
    return index < len(text) and '0' <= text[index] <= '9'


def _digits(text, index):
    while _digit(text, index):
        index += 1
    return index


class _Decoder:
    def __init__(self, doc, object_hook, parse_float, parse_int, parse_constant, object_pairs_hook):
        self.doc = doc
        self.position = 0
        self.object_hook = object_hook
        self.parse_float = float if parse_float is None else parse_float
        self.parse_int = int if parse_int is None else parse_int
        self.parse_constant = parse_constant
        self.object_pairs_hook = object_pairs_hook

    def error(self, message, position):
        raise JSONDecodeError(message, self.doc, position)

    def whitespace(self):
        doc = self.doc
        position = self.position
        while position < len(doc) and doc[position] in ' \t\n\r':
            position += 1
        self.position = position

    def peek(self):
        if self.position < len(self.doc):
            return self.doc[self.position]
        return ''

    def value(self, depth):
        char = self.peek()
        if char == '"':
            return self.string()
        if char == '[' or char == '{':
            if depth >= 32:
                raise RecursionError('JSON nesting exceeds the selected limit of 32')
            return self.array(depth) if char == '[' else self.object(depth)
        for literal, value in _LITERALS:
            if char == literal[0] and self.doc.startswith(literal, self.position):
                self.position += len(literal)
                if self.parse_constant is not None and type(value) is float:
                    return self.parse_constant(literal)
                return value
        return self.number()

    def number(self):
        doc = self.doc
        start = self.position
        position = start + (1 if self.peek() == '-' else 0)
        if not _digit(doc, position):
            self.error('Expecting value', start)
        position = position + 1 if doc[position] == '0' else _digits(doc, position)
        convert = self.parse_int
        if position < len(doc) and doc[position] == '.' and _digit(doc, position + 1):
            position = _digits(doc, position + 1)
            convert = self.parse_float
        if position < len(doc) and doc[position] in 'eE':
            exponent = position + 1
            if exponent < len(doc) and doc[exponent] in '+-':
                exponent += 1
            if _digit(doc, exponent):
                position = _digits(doc, exponent)
                convert = self.parse_float
        self.position = position
        return convert(doc[start:position])

    def unicode_unit(self, position):
        digits = self.doc[position + 1:position + 5]
        if len(digits) != 4:
            self.error('Invalid \\uXXXX escape', position)
        for char in digits:
            if char not in '0123456789abcdefABCDEF':
                self.error('Invalid \\uXXXX escape', position)
        return int(digits, 16)

    def string(self):
        doc = self.doc
        quote = self.position
        position = start = quote + 1
        parts = []
        while position < len(doc):
            char = doc[position]
            if char == '"':
                self.position = position + 1
                parts.append(doc[start:position])
                return ''.join(parts)
            if char < ' ':
                self.error('Invalid control character at', position)
            if char != '\\':
                position += 1
                continue
            parts.append(doc[start:position])
            position += 1
            if position == len(doc):
                break
            escape = doc[position]
            if escape in _ESCAPES:
                parts.append(_ESCAPES[escape])
                position += 1
            elif escape == 'u':
                point = self.unicode_unit(position)
                position += 5
                if 0xd800 <= point <= 0xdbff and doc.startswith('\\u', position):
                    low = self.unicode_unit(position + 1)
                    if 0xdc00 <= low <= 0xdfff:
                        point = 0x10000 + (point - 0xd800) * 1024 + low - 0xdc00
                        position += 6
                parts.append(chr(point))
            else:
                self.error('Invalid \\escape', position - 1)
            start = position
        self.error('Unterminated string starting at', quote)

    def array(self, depth):
        self.position += 1
        self.whitespace()
        values = []
        if self.peek() == ']':
            self.position += 1
            return values
        while True:
            values.append(self.value(depth + 1))
            self.whitespace()
            char = self.peek()
            if char == ']':
                self.position += 1
                return values
            if char != ',':
                self.error("Expecting ',' delimiter", self.position)
            comma = self.position
            self.position += 1
            self.whitespace()
            if self.peek() == ']':
                self.error('Illegal trailing comma before end of array', comma)

    def finish_object(self, values, pairs):
        if pairs is not None:
            return self.object_pairs_hook(pairs)
        if self.object_hook is not None:
            return self.object_hook(values)
        return values

    def object(self, depth):
        self.position += 1
        self.whitespace()
        values = {}
        pairs = None if self.object_pairs_hook is None else []
        if self.peek() == '}':
            self.position += 1
            return self.finish_object(values, pairs)
        while True:
            if self.peek() != '"':
                self.error('Expecting property name enclosed in double quotes', self.position)
            key = self.string()
            self.whitespace()
            if self.peek() != ':':
                self.error("Expecting ':' delimiter", self.position)
            self.position += 1
            self.whitespace()
            value = self.value(depth + 1)
            if pairs is None:
                values[key] = value
            else:
                pairs.append((key, value))
            self.whitespace()
            char = self.peek()
            if char == '}':
                self.position += 1
                return self.finish_object(values, pairs)
            if char != ',':
                self.error("Expecting ',' delimiter", self.position)
            comma = self.position
            self.position += 1
            self.whitespace()
            if self.peek() == '}':
                self.error('Illegal trailing comma before end of object', comma)


def loads(s, *, cls=None, object_hook=None, parse_float=None, parse_int=None,
          parse_constant=None, object_pairs_hook=None):
    if type(s) is bytes or type(s) is bytearray:
        raise NotImplementedError('Binary JSON input is outside json-basic/1')
    if type(s) is not str:
        raise TypeError('the JSON object must be str, bytes or bytearray, not ' + type(s).__name__)
    if cls is not None:
        raise NotImplementedError('Custom decoder classes are outside json-basic/1')
    if s.startswith('\ufeff'):
        raise JSONDecodeError('Unexpected UTF-8 BOM (decode using utf-8-sig)', s, 0)
    decoder = _Decoder(s, object_hook, parse_float, parse_int, parse_constant, object_pairs_hook)
    decoder.whitespace()
    result = decoder.value(0)
    decoder.whitespace()
    if decoder.position != len(s):
        decoder.error('Extra data', decoder.position)
    return result
