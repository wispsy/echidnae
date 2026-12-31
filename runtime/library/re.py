"""Selected regular-expression operations for the renderer text profile."""


ASCII = 256
_ASCII_TABLE_PATTERNS = (r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}\Z", r"[1-9][0-9]{0,18}")


def escape(pattern):
    if type(pattern) is not str:
        raise TypeError('the renderer text profile requires a string pattern')
    return ''.join('\\' + char if char in '()[]{}?*+-|^$\\.&~# \t\n\r\v\f' else char for char in pattern)


class Match:
    def __init__(self, pattern, string, hit):
        self.re = pattern
        self.string = string
        self._start, self._end, self._groups = hit

    def group(self, *groups):
        if not groups:
            return self._groups[0]
        values = []
        for group in groups:
            if type(group) not in (int, bool) or not 0 <= group < len(self._groups):
                raise IndexError('no such group')
            values.append(self._groups[group])
        return values[0] if len(values) == 1 else tuple(values)

    def __getitem__(self, group):
        return self.group(group)

    def start(self, group=0, /):
        self.group(group)
        return self._start if group == 0 else self._end - 1 - len(self._groups[1])

    def end(self, group=0, /):
        self.group(group)
        return self._end if group == 0 else self._end - 1

    def span(self, group=0, /):
        return (self.start(group), self.end(group))


class Pattern:
    def __init__(self, pattern):
        _renderer_re_validate(pattern)
        self.pattern = pattern

    def _match(self, string, start, full):
        hit = _renderer_re_match(self.pattern, string, start, full)
        return Match(self, string, hit) if hit is not None else None

    def fullmatch(self, string):
        return self._match(string, 0, True)

    def search(self, string):
        return self._match(string, 0, False)

    def finditer(self, string):
        start = 0
        while start <= len(string):
            match = self._match(string, start, False)
            if match is None:
                return
            yield match
            start = match.end()


def compile(pattern, flags=0):
    if flags != 0 and not (flags == ASCII and pattern in _ASCII_TABLE_PATTERNS):
        raise NotImplementedError('regular-expression flags are outside the renderer text profile')
    return pattern if isinstance(pattern, Pattern) else Pattern(pattern)


def fullmatch(pattern, string, flags=0):
    return compile(pattern, flags).fullmatch(string)


def search(pattern, string, flags=0):
    return compile(pattern, flags).search(string)


def finditer(pattern, string, flags=0):
    return compile(pattern, flags).finditer(string)
