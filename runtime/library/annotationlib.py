"""Selected annotation inspection formats for reviewed source."""


class Format:
    VALUE = 1
    STRING = 4


def get_annotations(obj, *, format=Format.VALUE):
    return dict(_annotationlib_get(obj, format))
