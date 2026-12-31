"""Dataclass construction for ordinary records in the selected library profile."""


class FrozenInstanceError(AttributeError):
    """A frozen record rejected an attribute write or deletion."""


MISSING = object()
_FACTORY = object()


class Field:
    def __init__(self, default, default_factory, init, repr, compare):
        self.name = None
        self.type = None
        self.default = default
        self.default_factory = default_factory
        self.init = init
        self.repr = repr
        self.compare = compare


def field(*, default=MISSING, default_factory=MISSING, init=True, repr=True, compare=True):
    if default is not MISSING and default_factory is not MISSING:
        raise ValueError('cannot specify both default and default_factory')
    return Field(default, default_factory, init, repr, compare)


def fields(record):
    result = getattr(record, '__dataclass_fields__', None)
    if result is None:
        raise TypeError('must be called with a dataclass type or instance')
    return tuple(result.values())


def _identifier(name):
    if type(name) is not str or not name:
        return False
    letters = '_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
    if name[0] not in letters:
        return False
    for character in name:
        if character not in letters + '0123456789':
            return False
    return True


def _init_function(cls, members, slots, frozen):
    names = [member.name for member in members]
    receiver = 'self'
    while receiver in names:
        receiver += '_'
    parameters = [receiver]
    body = []
    environment = {'_factory': _FACTORY, '_set': object.__setattr__}
    seen_default = False
    for index, member in enumerate(members):
        name = member.name
        default_name = '_default_' + str(index)
        factory_name = '_factory_' + str(index)
        value = name
        if member.init:
            if member.default_factory is not MISSING:
                parameters.append(name + '=_factory')
                environment[factory_name] = member.default_factory
                value = factory_name + '() if ' + name + ' is _factory else ' + name
                seen_default = True
            elif member.default is not MISSING:
                parameters.append(name + '=' + default_name)
                environment[default_name] = member.default
                seen_default = True
            else:
                if seen_default:
                    raise TypeError("non-default argument '" + name + "' follows default argument")
                parameters.append(name)
        elif member.default_factory is not MISSING:
            environment[factory_name] = member.default_factory
            value = factory_name + '()'
        elif slots and member.default is not MISSING:
            environment[default_name] = member.default
            value = default_name
        else:
            continue
        if frozen:
            body.append('    _set(' + receiver + ', ' + repr(name) + ', ' + value + ')')
        else:
            body.append('    ' + receiver + '.' + name + ' = ' + value)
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


def dataclass(cls=None, /, *, init=True, repr=True, eq=True, frozen=False, slots=False, match_args=True):
    def decorate(record):
        namespace = record.__dict__
        if record.__bases__ != (object,):
            raise TypeError('the selected dataclass profile requires a direct object base')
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
        members = {}
        for name in annotations:
            if not _identifier(name) or (name[:2] == '__' and name[-2:] == '__'):
                raise TypeError('unsupported dataclass field name: ' + str(name))
            item = namespace.get(name, MISSING)
            member = item if isinstance(item, Field) else field(default=item)
            member.name = name
            member.type = annotations[name]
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
        ordered = tuple(members.values())
        if init and '__init__' not in namespace:
            record.__init__ = _init_function(record, ordered, slots, frozen)
        if match_args and '__match_args__' not in namespace:
            record.__match_args__ = tuple(member.name for member in ordered if member.init)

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
