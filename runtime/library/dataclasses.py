"""Dataclass construction for ordinary records in the selected library profile."""


class FrozenInstanceError(AttributeError):
    """A frozen record rejected an attribute write or deletion."""


MISSING = object()
_FACTORY = object()


class Field:
    def __init__(self, default, default_factory, init, repr, compare, kw_only):
        self.name = None
        self.type = None
        self.default = default
        self.default_factory = default_factory
        self.init = init
        self.repr = repr
        self.compare = compare
        self.kw_only = kw_only


def field(*, default=MISSING, default_factory=MISSING, init=True, repr=True, compare=True, kw_only=MISSING):
    if default is not MISSING and default_factory is not MISSING:
        raise ValueError('cannot specify both default and default_factory')
    return Field(default, default_factory, init, repr, compare, kw_only)


def fields(record):
    result = getattr(record, '__dataclass_fields__', None)
    if result is None:
        raise TypeError('must be called with a dataclass type or instance')
    return tuple(result.values())


def _identifier(name):
    return type(name) is str and name.isascii() and name.isidentifier()


def _init_function(cls, members, slots, frozen):
    names = [member.name for member in members]
    receiver = 'self'
    while receiver in names:
        receiver += '_'
    parameters = [receiver]
    keyword_parameters = []
    body = []
    environment = {'_factory': _FACTORY, '_set': object.__setattr__}
    seen_default = False
    for index, member in enumerate(members):
        name = member.name
        value = name
        parameter = name
        has_default = member.default is not MISSING or member.default_factory is not MISSING
        if member.default_factory is not MISSING:
            binding = '_factory_' + str(index)
            environment[binding] = member.default_factory
            value = binding + '()'
            if member.init:
                parameter += '=_factory'
                value += ' if ' + name + ' is _factory else ' + name
        elif member.default is not MISSING and (member.init or slots):
            binding = '_default_' + str(index)
            environment[binding] = member.default
            if member.init:
                parameter += '=' + binding
            else:
                value = binding
        elif not member.init:
            continue
        if not member.init and member.default_factory is MISSING and not slots:
            continue
        if member.init:
            if member.kw_only:
                keyword_parameters.append(parameter)
            else:
                if seen_default and not has_default:
                    raise TypeError("non-default argument '" + name + "' follows default argument")
                seen_default = has_default
                parameters.append(parameter)
        if frozen:
            body.append('    _set(' + receiver + ', ' + repr(name) + ', ' + value + ')')
        else:
            body.append('    ' + receiver + '.' + name + ' = ' + value)
    if keyword_parameters:
        parameters += ['*'] + keyword_parameters
    if hasattr(cls, '__post_init__'):
        body.append('    ' + receiver + '.__post_init__()')
    if not body:
        body.append('    pass')
    # Keep generated function globals distinct from field parameter names.
    for name in names:
        if name in environment:
            raise TypeError('field name conflicts with record initializer: ' + name)
    source = 'def __init__(' + ', '.join(parameters) + '):\n' + '\n'.join(body) + '\n'
    exec(source, environment)
    return environment['__init__']


def dataclass(cls=None, /, *, init=True, repr=True, eq=True, frozen=False, slots=False, match_args=True, kw_only=False):
    def decorate(record):
        namespace = record.__dict__
        members = {}
        if record.__bases__ != (object,):
            bases = record.__bases__
            if len(bases) != 1 or not hasattr(bases[0], '__dataclass_fields__') or slots or hasattr(bases[0], '__slots__'):
                raise TypeError('the selected dataclass profile requires an ordinary dataclass base')
            if frozen != bases[0]._dataclass_frozen:
                if frozen:
                    raise TypeError('cannot inherit frozen dataclass from a non-frozen one')
                raise TypeError('cannot inherit non-frozen dataclass from a frozen one')
            members.update(bases[0].__dataclass_fields__)
        if slots and '__slots__' in namespace:
            raise TypeError(record.__name__ + ' already specifies __slots__')
        try:
            annotations = record.__annotations__
        except NameError as unresolved:
            try:
                from annotationlib import Format, get_annotations
            except ImportError:
                raise unresolved
            # The renderer only consumes the ordered field names and
            # defaults when a record refers to its own class.
            annotations = get_annotations(record, format=Format.STRING)
        for name in annotations:
            if not _identifier(name) or (name[:2] == '__' and name[-2:] == '__'):
                raise TypeError('unsupported dataclass field name: ' + str(name))
            item = getattr(record, name, MISSING)
            member = item if isinstance(item, Field) else field(default=item)
            member.name = name
            member.type = annotations[name]
            if member.kw_only is MISSING:
                member.kw_only = kw_only
            if member.default is not MISSING and type(member.default).__hash__ is None:
                raise ValueError('mutable default ' + str(type(member.default)) + ' for field ' + name + ' is not allowed: use default_factory')
            members[name] = member

        if slots:
            attributes = dict(namespace)
            for name in members:
                attributes.pop(name, None)
            for name in ('__dict__', '__weakref__', '__firstlineno__', '__static_attributes__'):
                attributes.pop(name, None)
            attributes['__slots__'] = tuple(members)
            record = type(record.__name__, record.__bases__, attributes)
        else:
            for name in members:
                if isinstance(namespace.get(name), Field):
                    default = members[name].default
                    if default is MISSING:
                        delattr(record, name)
                    else:
                        setattr(record, name, default)

        record.__dataclass_fields__ = members
        record._dataclass_frozen = frozen
        ordered = tuple(members.values())
        if init and '__init__' not in namespace:
            record.__init__ = _init_function(record, ordered, slots, frozen)
        if match_args and '__match_args__' not in namespace:
            record.__match_args__ = tuple(member.name for member in ordered if member.init and not member.kw_only)

        if repr and '__repr__' not in namespace:
            def record_repr(self):
                parts = [member.name + '=' + _repr(getattr(self, member.name)) for member in ordered if member.repr]
                return type(self).__qualname__ + '(' + ', '.join(parts) + ')'
            record.__repr__ = record_repr
        if eq and '__eq__' not in namespace:
            def record_eq(self, other):
                if type(self) is not type(other):
                    return NotImplemented
                for member in ordered:
                    if member.compare:
                        left = getattr(self, member.name)
                        right = getattr(other, member.name)
                        if left is not right and not left == right:
                            return False
                return True
            record.__eq__ = record_eq
            if '__hash__' not in namespace or namespace['__hash__'] is None:
                if frozen:
                    def record_hash(self):
                        return hash(tuple(getattr(self, member.name) for member in ordered if member.compare))
                    record.__hash__ = record_hash
                else:
                    record.__hash__ = None

        if frozen:
            if '__setattr__' in namespace or '__delattr__' in namespace:
                raise TypeError('Cannot overwrite frozen record attribute methods in class ' + record.__name__)
            def frozen_set(self, name, value):
                if type(self) is record or name in members:
                    raise FrozenInstanceError('cannot assign to field ' + _repr(name))
                object.__setattr__(self, name, value)
            def frozen_delete(self, name):
                if type(self) is record or name in members:
                    raise FrozenInstanceError('cannot delete field ' + _repr(name))
                object.__delattr__(self, name)
            record.__setattr__ = frozen_set
            record.__delattr__ = frozen_delete
        return record

    return decorate if cls is None else decorate(cls)


_repr = repr



def replace(*args, **kwargs):
    raise RuntimeError('Dataclass replacement is outside this selected profile.')
