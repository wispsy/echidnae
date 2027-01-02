"""Small operator profile implemented through the independent language core."""


def add(a, b):
    return a + b


def sub(a, b):
    return a - b


def mul(a, b):
    return a * b


def floordiv(a, b):
    return a // b


def mod(a, b):
    return a % b


def eq(a, b):
    return a == b


def lt(a, b):
    return a < b


def neg(a):
    return -a


def not_(a):
    return not a


def truth(a):
    return not not a


def getitem(a, b):
    return a[b]


def truediv(a, b, /):
    return a / b


def pow(a, b, /):
    return a ** b


def pos(a, /):
    return +a


def invert(a, /):
    return ~a


def ne(a, b, /):
    return a != b


def le(a, b, /):
    return a <= b


def gt(a, b, /):
    return a > b


def ge(a, b, /):
    return a >= b


def is_(a, b, /):
    return a is b


def is_not(a, b, /):
    return a is not b


def contains(a, b, /):
    return b in a


def setitem(a, b, c, /):
    a[b] = c


def delitem(a, b, /):
    del a[b]
