"""Explicit input sequences for isolated Spatial UI renderer fixtures."""


class FixtureInputError(ValueError):
    """The workload requested an unprovided or unexpected input."""


class _FixtureUUID:
    __slots__ = ('hex',)

    def __init__(self, value):
        self.hex = value


def _values(values, length, alphabet):
    items = tuple(values)
    for item in items:
        if type(item) is not str or len(item) != length or any(char not in alphabet for char in item):
            raise FixtureInputError('Invalid renderer fixture input.')
    if len(set(items)) != len(items):
        raise FixtureInputError('Renderer fixture inputs must be distinct within each sequence.')
    return items


class FixtureInputs:
    def __init__(self, uuids, tokens):
        self._uuids = _values(uuids, 32, '0123456789abcdef')
        self._tokens = _values(tokens, 32, 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-')
        self._uuid_index = 0
        self._token_index = 0

    def uuid4(self):
        if self._uuid_index == len(self._uuids):
            raise FixtureInputError('Missing renderer fixture UUID.')
        value = self._uuids[self._uuid_index]
        self._uuid_index += 1
        return _FixtureUUID(value)

    def token_urlsafe(self, size):
        if size != 24:
            raise FixtureInputError('Expected a 24-byte renderer fixture token request.')
        if self._token_index == len(self._tokens):
            raise FixtureInputError('Missing renderer fixture token.')
        value = self._tokens[self._token_index]
        self._token_index += 1
        return value

    def require_exhausted(self):
        if self._uuid_index != len(self._uuids) or self._token_index != len(self._tokens):
            raise FixtureInputError('Unused renderer fixture inputs.')
