"""Selected record dependencies from Spatial UI 0.2.1."""

from dataclasses import FrozenInstanceError
import re
from types import MappingProxyType

KEY = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}\Z")


PATH = re.compile(r"/[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*\Z")


class BindingError(ValueError):
    """The selected resource operation is unavailable in the current state."""


class TransportError(RuntimeError):
    """A bounded REST exchange did not produce a usable response."""


class ResourceSpec:
    __slots__ = ("path", "schema", "visible", "key_field")

    def __init__(self, path, schema, visible, key_field="key"):
        object.__setattr__(self, "path", path)
        object.__setattr__(self, "schema", schema)
        object.__setattr__(self, "visible", visible)
        object.__setattr__(self, "key_field", key_field)
        self.__post_init__()

    def __setattr__(self, name, value):
        raise FrozenInstanceError("cannot assign to field " + repr(name))

    def __delattr__(self, name):
        raise FrozenInstanceError("cannot delete field " + repr(name))

    def __post_init__(self):
        from spatial_ui.forms import NAME, FormSchema

        visible = tuple(self.visible)
        path = self.path
        if type(path) is not str or not PATH.fullmatch(path) or not isinstance(schema := self.schema, FormSchema):
            raise BindingError("Select an explicit resource path and typed form schema.")
        names = set()
        identity = None
        key_field = self.key_field
        for field in schema.fields:
            name = field.name
            names.add(name)
            if name == key_field:
                identity = field
        if identity is None or identity.kind != "text" or identity.disabled:
            raise BindingError("The resource identity must be a writable text field.")
        for name in visible:
            if type(name) is not str:
                raise BindingError("Select explicit visible field names.")
        visible_names = set(visible)
        if not names <= visible_names or len(visible) > 64 or len(visible_names) != len(visible):
            raise BindingError("Visible fields must include the identity and all form fields.")
        for name in visible:
            if not NAME.fullmatch(name):
                raise BindingError("Select explicit visible field names.")
        object.__setattr__(self, "visible", visible)

    def project(self, data):
        from spatial_ui.forms import FormError

        if type(data) is not dict or (key_field := self.key_field) not in data:
            raise TransportError("Expected a resource object.")
        result = {}
        for name in self.visible:
            if name in data:
                result[name] = data[name]
        for field in self.schema.fields:
            name = field.name
            if name not in result:
                raise TransportError("Resource omitted a declared field.")
            try:
                field.check(result[name])
            except FormError:
                raise TransportError("Resource field does not match its declaration.") from None
        key = result[key_field]
        if type(key) is not str or not KEY.fullmatch(key):
            raise TransportError("Expected a bounded domain key.")
        # Additional read-only fields use the same finite text/boolean profile.
        for value in result.values():
            if type(value) is not bool and (type(value) is not str or len(value.encode("utf-8")) > 4096):
                raise TransportError("Unsupported visible field value.")
        return MappingProxyType(result)
