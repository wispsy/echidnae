"""Selected record declarations from Spatial UI 0.2.1."""

from dataclasses import dataclass
import re

MAX_TEXT = 4096


NAME = re.compile(r"[A-Za-z][A-Za-z0-9_-]{0,63}\Z")


KINDS = frozenset({"text", "textarea", "select", "checkbox"})


class FormError(ValueError):
    """A form declaration or payload does not match the selected profile."""


def _text(value):
    if type(value) is not str:
        raise FormError("Expected bounded UTF-8 text.")
    try:
        if len(value.encode("utf-8")) > MAX_TEXT:
            raise FormError("Expected bounded UTF-8 text.")
    except UnicodeError:
        raise FormError("Expected bounded UTF-8 text.") from None


@dataclass(frozen=True, slots=True)
class Field:
    name: str
    kind: str = "text"
    required: bool = True
    default: str | bool | None = None
    disabled: bool = False

    def __post_init__(self):
        if type(self.name) is not str or not NAME.fullmatch(self.name) or type(self.kind) is not str or self.kind not in KINDS:
            raise FormError("Select a supported field name and kind.")
        if type(self.required) is not bool or type(self.disabled) is not bool:
            raise FormError("Field flags must be booleans.")
        if self.disabled and self.required:
            raise FormError("A disabled field cannot satisfy a required field.")
        if self.default is not None:
            self.check(self.default)

    def check(self, value):
        if self.kind == "checkbox":
            if type(value) is not bool:
                raise FormError("Checkboxes require booleans.")
        else:
            _text(value)


@dataclass(frozen=True, slots=True)
class FormSchema:
    fields: tuple[Field, ...]

    def __post_init__(self):
        fields = tuple(self.fields)
        if not 1 <= len(fields) <= 64:
            raise FormError("Declare between 1 and 64 typed fields.")
        names = set()
        for field in fields:
            if not isinstance(field, Field):
                raise FormError("Declare between 1 and 64 typed fields.")
        for field in fields:
            names.add(field.name)
        if len(names) != len(fields):
            raise FormError("Field names must be unique.")
        object.__setattr__(self, "fields", fields)
