"""Follow evaluation order, then transform a small inventory."""

events = []


def observe(label, value):
    events.append(label)
    return value


print(observe("low", 1) < observe("middle", 3) < observe("high", 5))
print(observe("left", 0) and observe("unused", 8))
print(observe("fallback", "") or observe("chosen", "stock"))
print(events)

inventory = {"apples": 6, "pears": 4}
adjusted = {**inventory, "pears": 5, "plums": 3}
standards = {name: count * 2 for name, count in adjusted.items() if count >= 4}
first, *rest = list(standards.items())
print(first, rest)
print([(name, count) for name, count in list(adjusted.items())[::-1]])
if (total := sum(standards.values())) > 20:
    print(total, standards.get("plums", 0))
