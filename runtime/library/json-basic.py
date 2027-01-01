"""JSON for bounded, owned Python values."""

__all__ = ['dumps']

_INF = float('inf')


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
