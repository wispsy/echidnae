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


def samples() -> tuple[OutputWidth, ...]:
    return (7, 11)


sample_type = samples.__annotations__["return"]
print(sample_type, samples(), sample_type.__origin__ is tuple)


def select(flag) -> tuple[OutputWidth, ...] | None:
    return samples() if flag else None


optional_samples = select.__annotations__["return"]
print(optional_samples, select(False), optional_samples.__args__[0] == sample_type)
