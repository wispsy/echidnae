"""CPython observations for the Mapping used by Spatial UI records."""

from collections.abc import Callable, Mapping
from types import MappingProxyType


class Rendered:
    events: Mapping[str, Callable[[], None]]


def observe():
    annotation = Rendered.__annotations__['events']
    print(annotation.__origin__ is Mapping, annotation.__args__[0] is str)
    print(annotation.__args__[1] == Callable[[], None])
    records = {'one': 1, 'two': 2}
    proxy = MappingProxyType(records)
    print(isinstance(records, Mapping), isinstance(proxy, Mapping))
    print(tuple(proxy), list(proxy.items()), proxy.get('missing', 7))
    records['one'] = 9
    print(proxy['one'])
    try:
        proxy['one'] = 4
    except TypeError:
        print('read-only')


observe()
