"""HTML callbacks for the selected renderer text profile."""


class HTMLParser:
    def __init__(self, *, convert_charrefs=True):
        if not convert_charrefs:
            raise NotImplementedError('the renderer text profile requires convert_charrefs=True')
        self.convert_charrefs = convert_charrefs
        self.reset()

    def reset(self):
        self.rawdata = ''
        self._starttag_text = None

    def get_starttag_text(self):
        return self._starttag_text

    def feed(self, data):
        self.rawdata += data
        self._parse(False)

    def close(self):
        self._parse(True)

    def _parse(self, final):
        while self.rawdata:
            count, kind, data, attrs = _renderer_html_token(self.rawdata, final)
            if not count:
                return
            if kind == 'starttag' or kind == 'startendtag':
                self._starttag_text = self.rawdata[:count]
                if kind == 'starttag':
                    self.handle_starttag(data, attrs)
                else:
                    self.handle_startendtag(data, attrs)
            elif kind == 'endtag':
                self.handle_endtag(data)
            elif kind == 'data':
                self.handle_data(data)
            elif kind == 'comment':
                self.handle_comment(data)
            elif kind == 'decl':
                self.handle_decl(data)
            elif kind == 'unknown_decl':
                self.unknown_decl(data)
            else:
                self.handle_pi(data)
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

    def handle_comment(self, data):
        pass

    def handle_decl(self, decl):
        pass

    def handle_pi(self, data):
        pass

    def unknown_decl(self, data):
        pass
