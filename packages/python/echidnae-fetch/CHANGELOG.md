# Changelog

## 0.2.0

- Move the Python import package from `javascript` to `echidnae.fetch` to avoid a
  namespace conflict. Update imports to `from echidnae.fetch import fetch`.
- Remove the placeholder `main()` function.

## 0.1.0

Initial release of `echidnae-fetch` for Python 3.14+.

- JavaScript-style Fetch API using the Python standard library.
- Promise chaining, request and response objects, headers, and JSON traversal.
