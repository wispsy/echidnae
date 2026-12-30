"""Selected real-number operations for Spatial UI layout."""

__all__ = ['isfinite']


def isfinite(value, /):
    if not isinstance(value, (int, float)):
        raise TypeError('must be real number, not ' + type(value).__name__)
    number = float(value)
    return number - number == 0.0
