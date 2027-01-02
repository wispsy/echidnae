"""Literal string annotations for the selected Spatial UI renderer fields."""

__all__ = ['Any', 'Literal', 'Self', 'TextIO', 'Union', 'get_args', 'get_origin', 'get_type_hints', 'overload']


class _StringLiteral:
    __slots__ = ('_arguments',)

    def __init__(self, arguments):
        self._arguments = arguments

    def __repr__(self):
        return 'typing.Literal[' + ', '.join(repr(item) for item in self._arguments) + ']'


class _LiteralForm:
    def __getitem__(self, argument):
        arguments = argument if type(argument) is tuple else (argument,)
        if not arguments or any(type(item) is not str for item in arguments):
            raise TypeError('This renderer registry requires literal string arguments.')
        return _StringLiteral(tuple(dict.fromkeys(arguments)))

    def __repr__(self):
        return 'typing.Literal'


Literal = _LiteralForm()



Self = object()


def overload(function):
    def unsupported(*args, **kwargs):
        raise RuntimeError('An overload declaration has no implementation.')
    return unsupported


class Any:
    """Marker for unconstrained type annotations."""


class TextIO:
    """Annotation marker for a text input or output stream."""


_GenericAlias = type(list[int])
Union = type(int | str)


def get_origin(annotation):
    if isinstance(annotation, _GenericAlias):
        return annotation.__origin__
    if isinstance(annotation, Union):
        return Union
    if isinstance(annotation, _StringLiteral):
        return Literal
    return None


def get_args(annotation):
    if isinstance(annotation, (_GenericAlias, Union)):
        return annotation.__args__
    if isinstance(annotation, _StringLiteral):
        return annotation._arguments
    return ()


def get_type_hints(object):
    """Return resolved annotations for a class or callable."""
    result = {}
    if isinstance(object, type):
        for base in reversed(object.__mro__):
            if getattr(base, '__module__', 'builtins') != 'builtins':
                result.update(base.__annotations__)
    else:
        annotations = getattr(object, '__annotations__', None)
        if annotations is None:
            if not callable(object):
                raise TypeError('get_type_hints requires an annotated class or callable')
            return result
        result.update(annotations)
    for name, annotation in result.items():
        if isinstance(annotation, str):
            raise NotImplementedError('string annotation resolution is outside the selected typing profile')
        if annotation is None:
            result[name] = type(None)
    return result
