"""Reflection over owned Python classes, functions and methods."""


def isclass(object):
    return isinstance(object, type)


def getmembers(object, predicate=None):
    """Return visible members outside the reserved double-underscore namespace."""
    result = []
    for name in dir(object):
        if name.startswith('__') and name.endswith('__'):
            continue
        try:
            value = getattr(object, name)
        except AttributeError:
            for base in object.__mro__ if isclass(object) else ():
                if name in base.__dict__:
                    value = base.__dict__[name]
                    break
            else:
                continue
        if predicate is None or predicate(value):
            result.append((name, value))
    return result


_EMPTY = object()
_FUNCTION_TYPE = type(lambda: None)


def _annotation_text(annotation):
    if annotation is None:
        return 'None'
    if isclass(annotation):
        name = annotation.__qualname__
        return name if annotation.__module__ == 'builtins' else annotation.__module__ + '.' + name
    return repr(annotation)


class Parameter:
    POSITIONAL_ONLY = 0
    POSITIONAL_OR_KEYWORD = 1
    VAR_POSITIONAL = 2
    KEYWORD_ONLY = 3
    VAR_KEYWORD = 4
    empty = _EMPTY

    def __init__(self, name, kind, default=_EMPTY, annotation=_EMPTY):
        self.name = name
        self.kind = kind
        self.default = default
        self.annotation = annotation

    def __str__(self):
        prefix = '*' if self.kind == self.VAR_POSITIONAL else '**' if self.kind == self.VAR_KEYWORD else ''
        text = prefix + self.name
        if self.annotation is not _EMPTY:
            text += ': ' + _annotation_text(self.annotation)
        if self.default is not _EMPTY:
            text += ('=' if self.annotation is _EMPTY else ' = ') + repr(self.default)
        return text


class Signature:
    empty = _EMPTY

    def __init__(self, parameters, return_annotation=_EMPTY):
        self.parameters = {parameter.name: parameter for parameter in parameters}
        self.return_annotation = return_annotation

    def __str__(self):
        parts = []
        last_kind = None
        for parameter in self.parameters.values():
            if last_kind == Parameter.POSITIONAL_ONLY and parameter.kind != last_kind:
                parts.append('/')
            if parameter.kind == Parameter.KEYWORD_ONLY and last_kind not in (Parameter.VAR_POSITIONAL, Parameter.KEYWORD_ONLY):
                parts.append('*')
            parts.append(str(parameter))
            last_kind = parameter.kind
        if last_kind == Parameter.POSITIONAL_ONLY:
            parts.append('/')
        text = '(' + ', '.join(parts) + ')'
        if self.return_annotation is not _EMPTY:
            text += ' -> ' + _annotation_text(self.return_annotation)
        return text


def signature(object):
    """Describe a Python function or bound method using its owned code metadata."""
    function = getattr(object, '__func__', object)
    if type(function) is not _FUNCTION_TYPE:
        raise ValueError('the selected inspect profile requires a Python function or bound method')
    code = function.__code__
    names = code.co_varnames
    positional = code.co_argcount
    keyword_end = positional + code.co_kwonlyargcount
    defaults = function.__defaults__ or ()
    keyword_defaults = function.__kwdefaults__ or {}
    annotations = function.__annotations__
    parameters = []
    start = 1 if function is not object else 0
    for index in range(start, positional):
        name = names[index]
        default_index = index - (positional - len(defaults))
        default = defaults[default_index] if default_index >= 0 else _EMPTY
        kind = Parameter.POSITIONAL_ONLY if index < code.co_posonlyargcount else Parameter.POSITIONAL_OR_KEYWORD
        parameters.append(Parameter(name, kind, default, annotations.get(name, _EMPTY)))
    has_varargs = bool(code.co_flags & 4)
    if has_varargs:
        name = names[keyword_end]
        parameters.append(Parameter(name, Parameter.VAR_POSITIONAL, annotation=annotations.get(name, _EMPTY)))
    for name in names[positional:keyword_end]:
        parameters.append(Parameter(name, Parameter.KEYWORD_ONLY, keyword_defaults.get(name, _EMPTY), annotations.get(name, _EMPTY)))
    if code.co_flags & 8:
        name = names[keyword_end + has_varargs]
        parameters.append(Parameter(name, Parameter.VAR_KEYWORD, annotation=annotations.get(name, _EMPTY)))
    return Signature(parameters, annotations.get('return', _EMPTY))
