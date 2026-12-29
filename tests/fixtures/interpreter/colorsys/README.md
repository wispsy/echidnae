# CPython 3.14.7 colorsys fixture

`original.py` is the unmodified [CPython 3.14.7 colorsys module](https://github.com/python/cpython/blob/v3.14.7/Lib/colorsys.py).
Its SHA-256 is `65e3dfbf7bad61d4d7d7731a69dd7e75a347fd350d91327a51010a94e6fd2f1d`.
The original and reduced source are covered by the [CPython license and notices](../../../../runtime/licenses/CPYTHON.txt).

[The reduction script](../../../../scripts/reduce_colorsys.py) uses CPython
3.14.7 and [Shimify 0.3.1](https://github.com/wispsy/shimify/tree/v0.3.1).
It drops the export list and three HLS constants from the extraction input
because Shimify rejects those global assignments. Both HSV definitions are
extracted individually with no dependency edges, checked against the unmodified
source, then assembled into the [reduced module](../../../../runtime/library/colorsys.py).
The original fixture is retained for comparison. The profile ships the reduced
source and the complete CPython notice.

```sh
python scripts/reduce_colorsys.py
```

Pass `--write` to regenerate the reduced module.
