"""HTML reference conversion in the selected renderer text profile."""


def escape(s, quote=True):
    replacements = {'&': '&amp;', '<': '&lt;', '>': '&gt;'}
    if quote:
        replacements['"'] = '&quot;'
        replacements["'"] = '&#x27;'
    return ''.join(replacements.get(char, char) for char in s)


def unescape(s):
    return _renderer_html_unescape(s)
