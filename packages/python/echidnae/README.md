# Echidnae

Independent language implementations and interoperability.

```sh
python -m pip install echidnae==0.1.0
```

Installs `echidnae-javascript`, `echidnae-json` and `echidnae-fetch`. Each component can also be installed independently and contributes to the implicit `echidnae` Python namespace.

```python
from echidnae.javascript import Array, Object, Math
from echidnae.json import JSON
from echidnae.fetch import fetch
```

Install `echidnae-python` separately for offline Python application tooling, or `@wispsy/echidnae-python` from npm for the JavaScript Python interpreter. See [the repository](https://github.com/wispsy/echidnae) for scope, examples and release notes.
