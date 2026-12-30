"""Escaping used by the selected renderer text profile."""


def escape(s, quote=True):
    replacements = {'&': '&amp;', '<': '&lt;', '>': '&gt;'}
    if quote:
        replacements['"'] = '&quot;'
        replacements["'"] = '&#x27;'
    return ''.join(replacements.get(char, char) for char in s)
