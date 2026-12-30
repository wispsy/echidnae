class Batch[T](list[T]):
    unit: T

    def parameter(self):
        return T


batch = Batch([7, 11])
parameter, = Batch.__type_params__
print(list(batch), batch.parameter() is parameter)
print(Batch.__annotations__['unit'] is parameter)
print(Batch.__orig_bases__[0].__args__[0] is parameter)

selected = Batch[int]
value = selected((2, 4))
print(list(value), value.__orig_class__ is selected)
print(selected.__origin__ is Batch, selected.__args__ == (int,))
