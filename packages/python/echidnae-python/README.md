# echidnae-python

Python 3.14+ tooling for assembling verified offline applications from explicit source and runtime assets. This is the Python interface; the independent JavaScript Python interpreter is distributed as `@wispsy/echidnae-python` on npm.

```sh
python -m pip install echidnae-python==0.3.0
echidnae-python --help
```

```python
from echidnae.python.interpreter import build_interpreter, read_interpreter
from echidnae.python.compiled import build_compiled, read_client
```

Runtime assets are supplied explicitly. Compiled applications require `echidnae-javascript==0.3.0` as build tooling. No compiler, interpreter binary or network download is installed implicitly. Existing versioned artifact identifiers are retained for compatibility. See the [application guides](https://github.com/wispsy/echidnae/tree/main/docs) and [migration guide](https://github.com/wispsy/echidnae/blob/main/docs/migration.md).

The interpreter remains an alpha implementation with explicit language and library profiles; installation does not certify unrestricted Python or third-party package compatibility. MIT license.
