"""Pass arithmetic, comparison and mapping operations as callbacks."""

from operator import contains, delitem, ge, is_, pow, setitem, truediv


def update(report, operation, unit, sample):
    setitem(report, unit, operation(*sample))


readings = {"retired": 0}
update(readings, truediv, "rate", (45, 6))
update(readings, pow, "squared", (3, 2))
if contains(readings, "retired"):
    delitem(readings, "retired")
print(readings)
print(ge(readings["squared"], readings["rate"]), is_(readings, readings))
