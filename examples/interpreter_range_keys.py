"""Group recurring schedules by the actual slots they cover."""

schedules = {
    range(0, 10, 3): "maintenance",
    range(1, 10, 2): "weekday",
}
print(schedules[range(0, 11, 3)], schedules[range(1, 11, 2)])

descending = {range(5, -2, -2): "reverse"}
empty = {range(0): "empty"}
singleton = {range(10, 11): "singleton"}
print(descending[range(5, -3, -2)], empty[range(20, 10)], singleton[range(10, 20, 20)])

large = 10**40
print(len({range(large), range(0, large, 1)}),
      len({(range(0, 10, 3),), (range(0, 11, 3),)}),
      len({frozenset([range(0)]), frozenset([range(99, 98)])}))
