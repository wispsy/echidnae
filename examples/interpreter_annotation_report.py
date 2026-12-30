from string.templatelib import Template


events = []


def observe(label, value):
    events.append(label)
    return value


def record(cls):
    fields = tuple(cls.__annotations__)

    def field_values(self):
        return [(field, getattr(self, field)) for field in fields]

    cls.field_values = field_values
    return cls


@record
class Reading:
    total: observe("field", int) = 7
    unit: str = "ms"

    def line(self, width: OutputWidth = 4) -> LineResult:
        parts: list[str] = []
        template = t"{self.total:0{width}d} {self.unit}"
        assert isinstance(template, Template)
        for part in template:
            if isinstance(part, str):
                parts.append(part)
            else:
                parts.append(format(part.value, part.format_spec))
        return "".join(parts)


OutputWidth = int
LineResult = str

reading = Reading()
print(reading.field_values())
print(reading.line())
annotations = reading.line.__annotations__
print(annotations["width"] is OutputWidth, annotations["return"] is LineResult)
print(annotations is Reading.line.__annotations__, events)


def report_samples():
    type SampleRow = tuple[Item, ...]
    Item = OutputWidth

    def samples() -> SampleRow | None:
        return (7, 11)

    sample_type = SampleRow.__value__
    optional_samples = samples.__annotations__["return"]
    print(sample_type, samples(), sample_type.__origin__ is tuple)
    print(optional_samples, optional_samples.__args__[0] is SampleRow)


report_samples()

type Series[T] = tuple[T, ...] | None

parameter = Series.__type_params__[0]
print(Series.__value__, Series.__value__.__parameters__[0] is parameter)
print(Series[OutputWidth], Series.__value__[OutputWidth])
