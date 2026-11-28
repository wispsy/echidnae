# Echidnae migration

Echidnae consolidates the language implementations in one repository while retaining independently installable distributions and release schedules. The original Pocket Python issue and pull-request history remains here. Existing wire formats retain their versioned identifiers; renaming a package does not silently revise an artifact format.

## Imported source histories

The following committed main revisions were imported without local working-tree changes. Full original histories are retained under the corresponding `history/` branches in this repository. Original repositories are archived with migration notices and retain their historical issues, releases and tags.

| Component | Former repository | Imported commit | Preserved branch |
| --- | --- | --- | --- |
| javascript | [wispsy/Python-JavaScript](https://github.com/wispsy/Python-JavaScript) | `6b566d32dd02b3035b904ef871d9af63c42c08aa` | `history/python-javascript` |
| json | [wispsy/JavaScript-JSON](https://github.com/wispsy/JavaScript-JSON) | `87201389b947f75edef4f1039e0e8d1baaa60360` | `history/javascript-json` |
| fetch | [wispsy/JavaScript-Fetch-API](https://github.com/wispsy/JavaScript-Fetch-API) | `c68b2d7273348b07fa5ae330d22d1fa85a0b3ff4` | `history/javascript-fetch-api` |

## Distribution mapping

| Former distribution | Replacement | Import |
| --- | --- | --- |
| Python-JavaScript | echidnae-javascript | echidnae.javascript |
| JavaScript-JSON | echidnae-json | echidnae.json |
| JavaScript-Fetch-API | echidnae-fetch | echidnae.fetch |
| pocket-python | echidnae-python | echidnae.python |
| — | @echidnae/python (npm) | JavaScript Python interpreter |

`echidnae` is the metadata-only Python umbrella for the JavaScript, JSON and Fetch components. Python offline application tooling remains independently installable. The JavaScript interpreter is distributed through npm.

The maintainer will delete the old PyPI projects manually after replacement publication and installation verification. No old PyPI project is deleted by the migration workflows.

## Development queue

Project 8 is now **Echidnae**. The seven open JavaScript roadmap issues were transferred to [#1004–#1010](https://github.com/wispsy/echidnae/issues/1004), preserving their scope, comments and original URL redirects. Former Project 10 retains completed component history and is closed to new work. The existing Python interpreter and application tracks remain in Project 8.
