def declare():
    def select[T, *Ts, **P](value: T) -> (Ts, P):
        return value

    return select


class Record[*Items, **Signature]:
    pass


type Arguments[*Ts = tuple[int], **P = [str]] = (Ts, P)

first, second = declare(), declare()
T, Ts, P = first.__type_params__
print(first(7), first.__annotations__["value"] is T)
print(first.__annotations__["return"][0] is Ts, first.__annotations__["return"][1] is P)
print(Ts is second.__type_params__[1], [p.__name__ for p in Record.__type_params__])
items, signature = Arguments.__type_params__
print(Arguments.__value__[0] is items, Arguments.__value__[1] is signature)
print(items.__default__, signature.__default__[0] is str)

positional, keywords = P.args, P.kwargs
print(positional, keywords)
print(positional.__origin__ is P, keywords.__origin__ is P)
print(positional == P.args, positional is P.args, keywords == second.__type_params__[2].kwargs)

type Defaulted[*Pack = *tuple[int, str]] = Pack
pack = Defaulted.__type_params__[0]
default = pack.__default__
print(default, default.__unpacked__, default is pack.__default__)
print(default.__typing_unpacked_tuple_args__ == (int, str))

type Framed[Head, *Pack, Tail] = tuple[Head, *Pack, Tail]
framed = Framed.__value__
print(framed[int, bool, str], framed[int, str].__args__ == (int, str))

type Signature[**P] = tuple[P, str]
template = Signature.__value__
print(template[[int, bool]] == template[int, bool], template[[]].__args__ == ((), str))

type Packet[T, *Ts = *tuple[str, bytes]] = list[tuple[T, *Ts]]
type Callback[**P = [int, str]] = list[tuple[bool, P]]
packet, callback = Packet.__value__, Callback.__value__
print(packet[int].__args__[0].__args__[1] == [str, bytes])
print(packet[int, float].__args__[0].__args__ == (int, float))
print(callback[()].__args__[0].__args__ == (bool, (int, str)))
print(callback[bytes].__args__[0].__args__ == (bool, (bytes,)))
