"""Observations for the selected Spatial UI numeric and annotation imports."""

from math import isfinite
from typing import Literal


class LayoutOptions:
    side: Literal['right', 'left', 'above', 'below']
    mode: Literal['fit', 'reflow']


def observe():
    for value in (0, True, -0.0, -2.5, 10**308, float('inf'), -float('inf'), float('nan')):
        print(isfinite(value))
    for value in (10**400, '3', None, 1j):
        try:
            print(isfinite(value))
        except (TypeError, OverflowError) as error:
            print(type(error).__name__, str(error))
    for name, annotation in LayoutOptions.__annotations__.items():
        print(name, annotation.__origin__ is Literal, annotation.__args__, repr(annotation))


if __name__ == '__main__':
    observe()
