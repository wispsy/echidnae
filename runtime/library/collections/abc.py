"""Collection ABCs and the protocols used by structural patterns."""

from abc import ABC, abstractmethod

__all__ = ["Sequence", "Mapping", "KeysView", "Callable"]


class Sequence(ABC):
    __slots__ = ()

    @abstractmethod
    def __getitem__(self, index):
        raise IndexError

    @abstractmethod
    def __len__(self):
        return 0

    def __iter__(self):
        index = 0
        try:
            while True:
                yield self[index]
                index += 1
        except IndexError:
            return

    def __contains__(self, value):
        for item in self:
            if item is value or item == value:
                return True
        return False


class Mapping(ABC):
    __slots__ = ()

    @abstractmethod
    def __getitem__(self, key):
        raise KeyError(key)

    @abstractmethod
    def __iter__(self):
        return iter(())

    @abstractmethod
    def __len__(self):
        return 0

    def get(self, key, default=None):
        try:
            return self[key]
        except KeyError:
            return default

    def keys(self):
        return KeysView(self)

    def __contains__(self, key):
        try:
            self[key]
        except KeyError:
            return False
        return True


class KeysView:
    __slots__ = ("_mapping",)

    def __init__(self, mapping):
        self._mapping = mapping

    def __len__(self):
        return len(self._mapping)

    def __iter__(self):
        yield from self._mapping

    def __contains__(self, key):
        return key in self._mapping


_abc_pattern_base(Sequence, "sequence")
_abc_pattern_base(Mapping, "mapping")


class Callable(ABC):
    __slots__ = ()

    @abstractmethod
    def __call__(self, *args, **kwargs):
        raise NotImplementedError
