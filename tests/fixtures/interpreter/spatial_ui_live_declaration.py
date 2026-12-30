"""Original Spatial UI live-declaration observations for CPython 3.14.7."""

from spatial_ui.forms import Field, FormError, FormSchema
from spatial_ui.live import LiveConfig
from spatial_ui.rest import BindingError, ResourceSpec, TransportError


def projection():
    schema = FormSchema((Field('key'), Field('title'), Field('enabled', 'checkbox')))
    spec = ResourceSpec('/records', schema, ('key', 'title', 'enabled'))
    config = LiveConfig('/records')
    baseline = {'key': 'r1', 'title': 'café ☕', 'enabled': True, 'private': 'internal'}
    print(config.declaration(spec, baseline))
    try:
        FormSchema((Field('key'), Field('key')))
    except FormError as error:
        print(error)
    try:
        config.declaration(spec, {'key': 'r1', 'title': 'café ☕', 'enabled': 'yes'})
    except TransportError as error:
        print(error)


def size_limit():
    schema = FormSchema((Field('key'),))
    extra = tuple('part' + str(index) for index in range(16))
    spec = ResourceSpec('/records', schema, ('key',) + extra)
    config = LiveConfig('/records')
    baseline = {'key': 'r1'}
    for name in extra:
        baseline[name] = ''
    fixed = len(config.declaration(spec, baseline).encode('utf-8'))
    remaining = 65536 - fixed
    for name in extra[:-1]:
        baseline[name] = 'é' * 2048
        remaining -= 4096
    baseline[extra[-1]] = 'x' * remaining
    result = config.declaration(spec, baseline)
    print(len(result.encode('utf-8')), len(result) < 65536)
    baseline[extra[-1]] += 'x'
    try:
        config.declaration(spec, baseline)
    except BindingError as error:
        print(error)


if __name__ == '__main__':
    projection()
    size_limit()
