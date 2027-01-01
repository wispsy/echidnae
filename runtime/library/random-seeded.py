"""Explicit integer-seeded random draws for reproducible workloads."""

__all__ = ['Random']


class Random:
    def __init__(self, x=None):
        self.seed(x)

    def seed(self, a=None, version=2):
        self.__state = _random_seed_state(a)

    def random(self, /):
        return _random_real_draw(self.__state)
