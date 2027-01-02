"""Callable selectors for indexing, attribute paths and method calls."""

__all__ = ['itemgetter', 'attrgetter', 'methodcaller']


class itemgetter:
    def __init__(self, item, /, *items):
        self._items = (item, *items)

    def __call__(self, obj, /):
        if len(self._items) == 1:
            return obj[self._items[0]]
        return tuple(obj[item] for item in self._items)


def _getattr_path(obj, path):
    for name in path:
        obj = getattr(obj, name)
    return obj


class attrgetter:
    def __init__(self, attr, /, *attrs):
        paths = []
        for name in (attr, *attrs):
            if not isinstance(name, str):
                raise TypeError('attribute name must be a string')
            paths.append(tuple(str.split(name, '.')))
        self._paths = tuple(paths)

    def __call__(self, obj, /):
        if len(self._paths) == 1:
            return _getattr_path(obj, self._paths[0])
        return tuple(_getattr_path(obj, path) for path in self._paths)


class methodcaller:
    def __init__(self, name, /, *args, **kwargs):
        if not isinstance(name, str):
            raise TypeError('method name must be a string')
        self._name = name
        self._args = args
        self._kwargs = kwargs

    def __call__(self, obj, /):
        return getattr(obj, self._name)(*self._args, **self._kwargs)
