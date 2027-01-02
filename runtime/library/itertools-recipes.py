"""Selected lazy iterator recipes for the independent source engine."""

__all__ = ['chain', 'pairwise', 'batched']


class chain:
    def __init__(self, *iterables):
        self._outer = iter(iterables)
        self._current = None

    @classmethod
    def from_iterable(cls, iterable, /):
        result = cls()
        result._outer = iter(iterable)
        return result

    def __iter__(self):
        return self

    def __next__(self):
        while self._outer is not None:
            if self._current is None:
                try:
                    self._current = iter(next(self._outer))
                except BaseException:
                    self._outer = None
                    raise
            try:
                return next(self._current)
            except StopIteration:
                self._current = None
        raise StopIteration


class pairwise:
    def __init__(self, iterable, /):
        self._iterator = iter(iterable)
        self._started = False
        self._previous = None

    def __iter__(self):
        return self

    def __next__(self):
        if self._iterator is None:
            raise StopIteration
        try:
            if not self._started:
                self._previous = next(self._iterator)
                self._started = True
            current = next(self._iterator)
        except BaseException:
            self._iterator = None
            self._previous = None
            raise
        result = (self._previous, current)
        self._previous = current
        return result


class batched:
    def __init__(self, iterable, n, *, strict=False):
        n = range(n).stop
        if n < -9223372036854775808 or n > 9223372036854775807:
            raise OverflowError('Python int too large to convert to C ssize_t')
        strict = bool(strict)
        if n < 1:
            raise ValueError('n must be at least one')
        self._iterator = iter(iterable)
        self._size = n
        self._strict = strict

    def __iter__(self):
        return self

    def __next__(self):
        if self._iterator is None:
            raise StopIteration
        batch = []
        try:
            for _ in range(self._size):
                batch.append(next(self._iterator))
        except StopIteration:
            self._iterator = None
            if not batch:
                raise
            if self._strict:
                raise ValueError('batched(): incomplete batch')
        except BaseException:
            self._iterator = None
            raise
        return tuple(batch)
