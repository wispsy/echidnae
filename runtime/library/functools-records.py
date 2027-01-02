"""Selected callable adapters for record processing."""

__all__ = ['partial', 'reduce']

_MISSING = object()


class partial:
    def __init__(self, func, /, *args, **keywords):
        if not callable(func):
            raise TypeError('the first argument must be callable')
        self.func = func
        self.args = args
        self.keywords = keywords

    def __call__(self, /, *args, **keywords):
        return self.func(*self.args, *args, **{**self.keywords, **keywords})


def reduce(function, iterable, /, initial=_MISSING):
    iterator = iter(iterable)
    if initial is _MISSING:
        try:
            initial = next(iterator)
        except StopIteration:
            raise TypeError('reduce() of empty iterable with no initial value') from None
    while True:
        try:
            value = next(iterator)
        except StopIteration:
            return initial
        initial = function(initial, value)
