"""Abstract-method helpers for the optional pattern ABC profile."""


def abstractmethod(function):
    function.__isabstractmethod__ = True
    return function


class ABCMeta(type):
    """Metaclass for classes that declare abstract methods."""

    def __new__(metaclass, name, bases, namespace, **keywords):
        cls = type.__new__(metaclass, name, bases, namespace, **keywords)
        abstract = []
        attributes = cls.__dict__
        for member in attributes:
            if getattr(attributes[member], "__isabstractmethod__", False):
                abstract.append(member)
        for base in bases:
            for member in getattr(base, "__abstractmethods__", ()):
                if member not in abstract:
                    resolved = getattr(cls, member, None)
                    if getattr(resolved, "__isabstractmethod__", False):
                        abstract.append(member)
        cls.__abstractmethods__ = frozenset(abstract)
        return cls


class ABC(metaclass=ABCMeta):
    """Base class for declaring abstract methods."""

    __slots__ = ()
