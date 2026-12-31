"""Literal string annotations for the selected Spatial UI renderer fields."""

__all__ = ['Literal']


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
