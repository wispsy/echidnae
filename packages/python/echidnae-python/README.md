<table>
  <tr>
    <td valign="middle">
      <img src="https://raw.githubusercontent.com/wispsy/echidnae/main/docs/assets/echidnae-python-avatar.png" width="75" alt="echidnae-python mark" />
    </td>
    <td valign="middle">
      <h1>echidnae-python</h1>
      <a href="https://github.com/wispsy/echidnae/blob/main/docs/manual-verification.md"><img src="https://img.shields.io/badge/CI%20%F0%9F%8D%91-manual-737373" alt="CI: manual" /></a>
      <a href="https://pypi.org/project/echidnae-python/"><img src="https://img.shields.io/pypi/v/echidnae-python?label=pypi" alt="pypi" /></a>
      <a href="https://www.python.org/"><img src="https://img.shields.io/badge/python-3.14%2B-blue" alt="python 3.14+" /></a>
    </td>
  </tr>
</table>

Python 3.14+ tooling for assembling verified offline applications from explicit source and runtime assets. This is the Python interface; the independent JavaScript Python interpreter is distributed as `@echidnae/python` on npm.

## Quickstart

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

## Documentation

- [Echidnae source and package guide](https://github.com/wispsy/echidnae)
- [Evok package management and builds](https://github.com/wispsy/evok)
