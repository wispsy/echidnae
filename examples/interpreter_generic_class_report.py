class Batch[T](list[T]):
    unit: T

    def parameter(self):
        return T


batch = Batch([7, 11])
parameter, = Batch.__type_params__
print(list(batch), batch.parameter() is parameter)
print(Batch.__annotations__['unit'] is parameter)
print(Batch.__orig_bases__[0].__args__[0] is parameter)
