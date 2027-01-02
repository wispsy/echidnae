"""Group order lines, sort the groups and price their subtotals."""

from collections import defaultdict
from functools import partial, reduce
from operator import attrgetter, itemgetter, methodcaller


class Order:
    def __init__(self, customer, *amounts):
        self.customer = customer
        self.amounts = amounts

    def subtotal(self, *, factor=1):
        return sum(self.amounts) * factor


def append_order(groups, order):
    groups[order.customer].append(order)
    return groups


def price(order, *, factor):
    return methodcaller("subtotal", factor=factor)(order)


rows = [("North", 4, 5), ("South", 7), ("North", 2)]
orders = [Order(*row) for row in rows]
groups = reduce(append_order, orders, initial=defaultdict(list))
wholesale = partial(price, factor=2)
for name, entries in sorted(groups.items(), key=itemgetter(0)):
    print(name, [wholesale(entry) for entry in entries])

print(itemgetter(2, 0)(rows[0]))
print(attrgetter("customer", "amounts")(orders[0]))
print(wholesale(orders[0], factor=3))
