"""Render a plain-text report from nested, structured template values."""

from string.templatelib import Interpolation, Template, convert


def render(template):
    chunks = []
    for part in template:
        if isinstance(part, Interpolation):
            if isinstance(part.value, Template):
                if part.conversion is not None or part.format_spec:
                    raise ValueError("format the contents of a nested report")
                chunks.append(render(part.value))
            else:
                chunks.append(format(convert(part.value, part.conversion), part.format_spec))
        else:
            chunks.append(part)
    return "".join(chunks)


name = "café"
total = 7
width = 4
row = t"{name!a}: {total:0{width}d}"
summary = t"Inventory\n" + Template(Interpolation(row, "row")) + t" ({total=})"
print(render(summary))
