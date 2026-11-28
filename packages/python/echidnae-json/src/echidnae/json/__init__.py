"""Parse JSON into dictionaries with JavaScript-style attribute access."""

from json import JSONDecodeError

from ._parser import JSONObject, JSONValue, dumps, load, loads, parse, stringify

__all__ = [
    "JSONDecodeError",
    "JSONObject",
    "JSONValue",
    "dumps",
    "load",
    "loads",
    "parse",
    "stringify",
]


class JSON:
    """JSON operations with Python values and attribute-access dictionaries."""

    parse = staticmethod(parse)
    loads = staticmethod(loads)
    load = staticmethod(load)
    dumps = staticmethod(dumps)
    stringify = staticmethod(stringify)


__all__.append("JSON")
