"""Bind an order function and observe unpacking and closure state."""

events = []


def observe(label, value):
    events.append(label)
    return value


def order(name, /, count=2, *extras, unit=3, **options):
    return name, count * unit, extras, options


print(order(observe("name", "tea"), *observe("args", [5, "iced"]),
            unit=observe("unit", 4), **observe("options", {"name": "label"})))
print(order("cake"), events)

try:
    order("tea", unit=2, **{"unit": 4})
except TypeError:
    print("duplicate keyword")


def tally(start):
    total = start

    def update(amount=1):
        nonlocal total
        total += amount
        return total

    return update


left = tally(3)
right = tally(10)
print(left(), left(4), right())
