"""Selected annotation inspection formats for reviewed source."""


class Format:
    VALUE = 1
    FORWARDREF = 3
    STRING = 4


class ForwardRef:
    def __init__(self, arg, *, module=None, owner=None, is_class=False):
        if type(arg) is not str:
            raise TypeError('Forward reference must be a string')
        self._arg = arg
        self._module = module
        self._owner = owner
        self._is_class = is_class

    @property
    def __forward_arg__(self):
        return self._arg

    @property
    def __forward_module__(self):
        return self._module

    def __eq__(self, other):
        if type(other) is not ForwardRef:
            return NotImplemented
        return (self._arg == other._arg and self._module == other._module
                and self._owner is other._owner and self._is_class == other._is_class)


def get_annotations(obj, *, format=Format.VALUE):
    if format == Format.FORWARDREF:
        try:
            return dict(_annotationlib_get(obj, Format.VALUE))
        except NameError:
            pass
    return dict(_annotationlib_get(obj, format))
