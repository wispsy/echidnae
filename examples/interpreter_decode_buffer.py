"""Read a packet header from bytes, a receive buffer and a view."""

packet = b"temp=15\xc2\xb0C\xff"
print(str(packet, "utf-8", "backslashreplace"))
buffer = bytearray(packet)
print(str(object=buffer, errors="replace"))
header = memoryview(buffer)[:7]
print(str(header, encoding="ascii"))
header.release()
print(str(object="ready"))
