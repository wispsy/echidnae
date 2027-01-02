"""Trace cooperative method resolution and class creation."""

events = []


class Label:
    def __set_name__(self, owner, name):
        events.append((owner.__name__, name))
        self.name = name

    def __get__(self, instance, owner):
        return (owner.__name__, self.name)


class Root:
    tag = Label()

    def __init_subclass__(cls, *, category="general"):
        super().__init_subclass__()
        events.append((cls.__name__, category))

    def route(self):
        return ["root"]

    @classmethod
    def owner(cls):
        return cls.__name__


class Left(Root):
    def route(self):
        return ["left", *super().route()]


class Right(Root):
    def route(self):
        return ["right", *super().route()]


class Leaf(Left, Right, category="stock"):
    @property
    def code(self):
        return "-".join(self.route())


print(events)
leaf = Leaf()
print([item.__name__ for item in Leaf.__mro__])
print(leaf.route(), leaf.code, leaf.tag, Leaf.owner())
try:
    class Conflict(Left, Leaf):
        pass
except TypeError:
    print("inconsistent MRO")
