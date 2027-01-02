"""Read exact numeric lexemes and inspect duplicate report fields."""

from json import loads


def read_fields(pairs):
    fields = {}
    for name, value in pairs:
        if name in fields:
            print("duplicate", name)
        fields[name] = value
    return fields


report = loads(
    '{"amount":1.250e2,"count":-0,"meta":{"count":2,"count":3},"bad":NaN}',
    parse_float=lambda token: ("decimal", token),
    parse_int=lambda token: ("integer", token),
    parse_constant=lambda token: ("invalid", token),
    object_pairs_hook=read_fields,
)
print(report)
