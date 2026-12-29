"""Selected CPython template-string APIs."""

# The type identities come from the interpreter's own literal values.
# convert is from CPython 3.14.7 Lib/string/templatelib.py.
# CPython license and notices: ../../licenses/CPYTHON.txt
Template = t''.__class__
Interpolation = t'{None}'.interpolations[0].__class__


def convert(obj, /, conversion):
    """Convert *obj* using formatted string literal semantics."""
    if conversion is None:
        return obj
    if conversion == 'r':
        return repr(obj)
    if conversion == 's':
        return str(obj)
    if conversion == 'a':
        return ascii(obj)
    raise ValueError(f'invalid conversion specifier: {conversion}')
