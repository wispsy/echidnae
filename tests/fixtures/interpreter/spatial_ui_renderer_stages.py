"""Inputs for running selected pinned renderer methods in isolation."""

# These fixture carriers supply the values normally provided by template
# compilation and layout resolution. The renderer methods come from the
# original wheel and its manifest-verified reduction.
class Text:
    def __init__(self, value):
        self.value = value


class Rect:
    x = 0
    y = 0
    width = 1
    height = 1


class Layout:
    columns = 2
    rows = 2
    mode = 'fit'
    breakpoints = ()

    def __init__(self):
        self.rects = {'buy': Rect()}

    def resolve(self, placements):
        assert list(placements) == ['buy'] and isinstance(placements['buy'], Rect)
        return self


def layout_rules():
    print(_Renderer().rules('g0', Layout(), 'fit'))


def escaped_text():
    renderer = _Renderer()
    text = Text('tea & <milk>')
    print(renderer.node(text))
    try:
        renderer.node(text, in_grid=True)
    except TemplateError as error:
        print(error)


class Motion:
    duration = 180
    easing = 'linear'


class Element:
    tag = 'button'
    key = 'buy'
    place = None
    layout = None
    live = None
    on_form = None

    def __init__(self, caption, callback):
        self.attributes = (('title', caption),)
        self.children = (Text(caption),)
        self.motion = Motion()
        self.on_click = callback


def button_callback():
    global secrets
    calls = []

    def callback():
        calls.append('clicked')

    token = 'A' * 32
    secrets = FixtureInputs((), (token,))
    node = Element('tea & <milk>', callback)
    renderer = _Renderer()
    print(renderer.node(node))
    print(renderer.events[token] is callback)
    renderer.events[token]()
    print(calls)
    secrets.require_exhausted()
    secrets = FixtureInputs((), ())
    try:
        _Renderer().node(node)
    except FixtureInputError as error:
        print(error)
    try:
        validate_attribute('data-sui-fixture', 'reserved')
    except TemplateError as error:
        print(error)


def template_marker():
    global uuid
    marker = '0123456789abcdef0123456789abcdef'
    uuid = FixtureInputs((marker,), ())
    caption = 'tea & <milk>'
    template = t'<b>{caption}</b>'
    compiler = _Compiler(template)
    print(compiler.prefix)
    print(compiler.parts(compiler.source))
    uuid.require_exhausted()
    uuid = FixtureInputs((), ())
    try:
        _Compiler(template)
    except FixtureInputError as error:
        print(error)


class GridElement(Element):
    tag = 'div'
    key = None

    def __init__(self, button):
        self.attributes = ()
        self.children = (button,)
        self.layout = Layout()
        self.motion = None
        self.on_click = None


def composed_grid():
    global secrets
    calls = []

    def callback():
        calls.append('clicked')

    token = 'A' * 32
    secrets = FixtureInputs((), (token,))
    button = Element('tea & <milk>', callback)
    button.place = Rect()
    renderer = _Renderer()
    print(renderer.node(GridElement(button)))
    print('\n'.join(renderer.styles))
    print(renderer.events[token] is callback)
    renderer.events[token]()
    print(calls)
    secrets.require_exhausted()
