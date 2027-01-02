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


def _resolve_hint(annotation, globals, locals, resolving=()):
    if isinstance(annotation, str):
        if annotation in resolving:
            raise NameError('recursive type annotation: ' + annotation)
        value = eval(annotation, globals, locals)
        return _resolve_hint(value, globals, locals, resolving + (annotation,))
    if annotation is None:
        return type(None)
    if isinstance(annotation, (_GenericAlias, Union)):
        args = annotation.__args__
        resolved = tuple(_resolve_hint(arg, globals, locals, resolving) for arg in args)
        if all(before is after for before, after in zip(args, resolved)):
            return annotation
        if isinstance(annotation, Union):
            result = resolved[0]
            for arg in resolved[1:]:
                result = result | arg
            return result
        return annotation.__origin__[resolved]
    return annotation


def _resolve_hints(owner, annotations, globals, locals):
    if not annotations:
        return {}
    parameters = getattr(owner, '__type_params__', ())
    if parameters:
        locals = dict(locals)
        for parameter in parameters:
            if parameter.__name__ not in locals and parameter.__name__ not in globals:
                locals[parameter.__name__] = parameter
    return {name: _resolve_hint(annotation, globals, locals) for name, annotation in annotations.items()}


def get_type_hints(object, globalns=None, localns=None, include_extras=False):
    """Resolve owned annotations in the namespaces where they were defined."""
    if isinstance(object, type):
        result = {}
        for base in reversed(object.__mro__):
            if getattr(base, '__module__', 'builtins') == 'builtins':
                continue
            annotations = base.__annotations__
            if not annotations:
                continue
            globals = _typing_globals(base) if globalns is None else globalns
            locals = dict(vars(base)) if localns is None else localns
            if localns is None and globalns is None:
                globals, locals = locals, globals
            result.update(_resolve_hints(base, annotations, globals, locals))
        return result
    annotations = getattr(object, '__annotations__', None)
    if annotations is None:
        if not callable(object):
            raise TypeError('get_type_hints requires an annotated class, module or callable')
        return {}
    globals = _typing_globals(object) if globalns is None else globalns
    locals = globals if localns is None else localns
    return _resolve_hints(object, annotations, globals, locals)
