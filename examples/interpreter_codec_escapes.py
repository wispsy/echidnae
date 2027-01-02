"""Preserve unrepresentable text and malformed bytes in diagnostic logs."""

label = "café / 東京 / 🍎"
print(label.encode("ascii", "backslashreplace"))
print(label.encode("latin-1", "xmlcharrefreplace"))

packet = b"start\xe2\x82!\xff:end"
print(packet.decode("utf-8", "backslashreplace"))
print(bytearray("a\ud800b", "utf-8", "backslashreplace"))
