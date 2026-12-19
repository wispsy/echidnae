<table>
  <tr>
    <td valign="middle">
      <img src="https://raw.githubusercontent.com/wispsy/echidnae/main/docs/assets/echidnae-avatar.png" width="75" alt="echidnae mark" />
    </td>
    <td valign="middle">
      <h1>echidnae</h1>
      <a href="https://github.com/wispsy/echidnae/blob/main/docs/manual-verification.md"><img src="https://img.shields.io/badge/CI%20%F0%9F%8D%91-manual-737373" alt="CI: manual" /></a>
      <a href="https://pypi.org/project/echidnae/"><img src="https://img.shields.io/pypi/v/echidnae?label=pypi" alt="pypi" /></a>
      <a href="https://www.python.org/"><img src="https://img.shields.io/badge/python-3.14%2B-blue" alt="python 3.14+" /></a>
    </td>
  </tr>
</table>

Independent language implementations and interoperability.

In an existing [Evok](https://github.com/wispsy/evok) project, run

```sh
ev add echidnae
ev install
```

## Quickstart

```sh
python -m pip install echidnae
```

Installs `echidnae-javascript`, `echidnae-json` and `echidnae-fetch`. Each component can also be installed independently and contributes to the implicit `echidnae` Python namespace.

```python
from echidnae.javascript import Array, Object, Math
from echidnae.json import JSON
from echidnae.fetch import fetch
```

Install `echidnae-python` separately for offline Python application tooling, or `@echidnae/python` from npm for the JavaScript Python interpreter. See [the repository](https://github.com/wispsy/echidnae) for scope, examples and release notes.

## Documentation

- [Echidnae source and package guide](https://github.com/wispsy/echidnae)
- [Evok package management and builds](https://github.com/wispsy/evok)
