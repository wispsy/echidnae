"""Binary search on explicitly supplied sorted sequences."""


def _search(a, x, lo, hi, key, right):
    if not isinstance(lo, int) or (hi is not None and not isinstance(hi, int)):
        raise TypeError('the selected bisect profile requires integer bounds')
    if lo < 0:
        raise ValueError('lo must be non-negative')
    if hi is None or hi == -1:
        hi = len(a)
    while lo < hi:
        mid = (lo + hi) // 2
        item = a[mid]
        if key is not None:
            item = key(item)
        if right:
            if x < item:
                hi = mid
            else:
                lo = mid + 1
        elif item < x:
            lo = mid + 1
        else:
            hi = mid
    return lo


def bisect_left(a, x, lo=0, hi=None, *, key=None):
    return _search(a, x, lo, hi, key, False)


def bisect_right(a, x, lo=0, hi=None, *, key=None):
    return _search(a, x, lo, hi, key, True)


bisect = bisect_right
