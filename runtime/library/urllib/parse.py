"""Text URL splitting for the selected renderer profile."""


class SplitResult(tuple):
    __slots__ = ()

    def __new__(cls, scheme, netloc, path, query, fragment):
        return tuple.__new__(cls, (scheme, netloc, path, query, fragment))

    def __repr__(self):
        return f'SplitResult(scheme={self.scheme!r}, netloc={self.netloc!r}, path={self.path!r}, query={self.query!r}, fragment={self.fragment!r})'

    scheme = property(lambda self: self[0])
    netloc = property(lambda self: self[1])
    path = property(lambda self: self[2])
    query = property(lambda self: self[3])
    fragment = property(lambda self: self[4])

    @property
    def username(self):
        return _renderer_url_hostinfo(self.netloc)[0]

    @property
    def password(self):
        return _renderer_url_hostinfo(self.netloc)[1]

    @property
    def hostname(self):
        return _renderer_url_hostinfo(self.netloc)[2]

    @property
    def port(self):
        port = _renderer_url_hostinfo(self.netloc)[3]
        if port is None:
            return None
        for character in port:
            if character not in '0123456789':
                raise ValueError(f'Port could not be cast to integer value as {port!r}')
        number = int(port)
        if number > 65535:
            raise ValueError('Port out of range 0-65535')
        return number


def urlsplit(url, scheme='', allow_fragments=True):
    return SplitResult(*_renderer_urlsplit(url, scheme, bool(allow_fragments)))



def quote(*args, **kwargs):
    raise RuntimeError('URL quoting is outside this selected profile.')
