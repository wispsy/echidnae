"""HTML callbacks for the selected renderer text profile."""


class HTMLParser:
    def __init__(self, *, convert_charrefs=True):
        self.convert_charrefs = convert_charrefs
        self.reset()

    def reset(self):
        self.rawdata = ''
        self._starttag_text = None
        self._line = 1
        self._column = 0
        self._raw_tag = ''

    def getpos(self):
        return self._line, self._column

    def get_starttag_text(self):
        return self._starttag_text

    def feed(self, data):
        self.rawdata += data
        self._parse(False)

    def close(self):
        self._parse(True)

    def _parse(self, final):
        while self.rawdata:
            count, kind, data, attrs = _renderer_html_token(self.rawdata, final, bool(self.convert_charrefs), self._raw_tag)
            if not count:
                return
            consumed = self.rawdata[:count]
            if kind == 'starttag' or kind == 'startendtag':
                self._starttag_text = consumed
                if kind == 'starttag':
                    self.handle_starttag(data, attrs)
                    if data in ('script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'textarea', 'title'):
                        self._raw_tag = data
                else:
                    self.handle_startendtag(data, attrs)
            elif kind == 'endtag':
                self.handle_endtag(data)
                self._raw_tag = ''
            elif kind == 'data':
                self.handle_data(data)
            elif kind == 'entityref':
                self.handle_entityref(data)
            elif kind == 'charref':
                self.handle_charref(data)
            elif kind == 'comment':
                self.handle_comment(data)
            elif kind == 'decl':
                self.handle_decl(data)
            elif kind == 'unknown_decl':
                self.unknown_decl(data)
            else:
                self.handle_pi(data)
            lines = consumed.count('\n')
            if lines:
                self._line += lines
                self._column = len(consumed) - consumed.rfind('\n') - 1
            else:
                self._column += count
            self.rawdata = self.rawdata[count:]

    def handle_starttag(self, tag, attrs):
        pass

    def handle_endtag(self, tag):
        pass

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_data(self, data):
        pass

    def handle_entityref(self, name):
        pass

    def handle_charref(self, name):
        pass

    def handle_comment(self, data):
        pass

    def handle_decl(self, decl):
        pass

    def handle_pi(self, data):
        pass

    def unknown_decl(self, data):
        pass
