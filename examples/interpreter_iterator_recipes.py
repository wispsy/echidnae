"""Read sensor results in order, group uploads and report transitions."""

from itertools import batched, chain, pairwise


def readings():
    print("morning")
    yield [10, 12]
    print("afternoon")
    yield [15, 13, 16]


stream = chain.from_iterable(readings())
print("ready")
print(next(stream))
print(list(batched(stream, 3)))

for earlier, later in pairwise(chain([10, 12], [], [15, 13])):
    print(later - earlier)

try:
    print(list(batched([10, 12, 15], 2, strict=True)))
except ValueError:
    print("partial upload")
