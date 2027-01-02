"""Selected native type exports for offline record declarations."""

MappingProxyType = type(dict.__dict__)


GenericAlias = type(list[int])
UnionType = type(int | str)
NoneType = type(None)


class _Slotted:
    __slots__ = ('value',)


MemberDescriptorType = type(_Slotted.value)
del _Slotted
