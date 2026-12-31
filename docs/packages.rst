Packages
========

The Python distributions share the ``echidnae`` namespace. Each distribution
and the npm package has its own version and release history.

echidnae
--------

Installs the JavaScript interoperability, JSON and Fetch packages. Add
``echidnae[python]`` for offline Python application tooling.

`Installation guide <https://github.com/wispsy/echidnae/blob/main/README.md>`_

echidnae-python
---------------

Build and run verified offline Python applications. The ``echidnae-python``
CLI assembles the runtime, sources and explicit library and resource grants.

`Python application tooling <https://github.com/wispsy/echidnae/tree/main/packages/python/echidnae-python>`_

echidnae-javascript
-------------------

Use JavaScript-style values from Python and compile supported Python to
JavaScript. Import the package as ``echidnae.javascript``.

`JavaScript interoperability <https://github.com/wispsy/echidnae/tree/main/packages/python/echidnae-javascript>`_

echidnae-json
-------------

Parse, serialize and traverse JSON with JavaScript-style values through
``echidnae.json``.

`JSON package <https://github.com/wispsy/echidnae/tree/main/packages/python/echidnae-json>`_

echidnae-fetch
--------------

Use JavaScript-style Fetch and Promise APIs through ``echidnae.fetch``.

`Fetch package <https://github.com/wispsy/echidnae/tree/main/packages/python/echidnae-fetch>`_

.. _echidnae-python-npm:

@echidnae/python
----------------

Run bounded, verified Python source and bytecode from Node.js or Chromium.
The package exports the interpreter and browser host and worker integrations.

`npm runtime guide <https://github.com/wispsy/echidnae/tree/main/packages/javascript/echidnae-python>`_
