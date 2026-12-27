"""Abstract-method helpers for the optional pattern ABC profile."""


def abstractmethod(function):
    function.__isabstractmethod__ = True
    return function
