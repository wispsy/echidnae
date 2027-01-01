"""Explicit integer-seeded random draws for reproducible workloads."""

__all__ = ['Random']
_UNIT_STEP = 1


class Random:
    def __init__(self, x=None):
        self.seed(x)

    def seed(self, a=None, version=2):
        self.__state = _random_seed_state(a)

    def random(self, /):
        return _random_real_draw(self.__state)

    def getrandbits(self, k, /):
        return _random_bit_draw(self.__state, _random_index(k))

    def _randbelow(self, limit):
        bits = len(bin(limit)) - 2
        draw = self.getrandbits(bits)
        while draw >= limit:
            draw = self.getrandbits(bits)
        return draw

    def randrange(self, start, stop=None, step=_UNIT_STEP):
        first = _random_index(start)
        if stop is None:
            if step is not _UNIT_STEP:
                raise TypeError('Missing a non-None stop argument')
            if first <= 0:
                raise ValueError('empty range for randrange()')
            return self._randbelow(first)
        width = _random_index(stop) - first
        stride = _random_index(step)
        if not stride:
            raise ValueError('zero step for randrange()')
        if not width or (width > 0) != (stride > 0):
            if stride == 1:
                raise ValueError(f'empty range in randrange({start}, {stop})')
            raise ValueError(f'empty range in randrange({start}, {stop}, {step})')
        count = (abs(width) - 1) // abs(stride) + 1
        return first + stride * self._randbelow(count)

    def choice(self, seq):
        if not len(seq):
            raise IndexError('Cannot choose from an empty sequence')
        return seq[self._randbelow(len(seq))]
