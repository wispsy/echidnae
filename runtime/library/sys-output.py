"""Interpreter-owned stdout for output-only scripts."""


class _Output:
    def write(self, text):
        return _write_stdout(text)

    def flush(self):
        pass

    def isatty(self):
        return False


stdout = _Output()
