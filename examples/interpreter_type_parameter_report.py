type Series[T: Number = Number, U: (str, bytes) = str] = tuple[T, U, ...]

Number = int
number, unit = Series.__type_params__

print(number.__bound__ is Number, number.has_default(), unit.__constraints__ == (str, bytes))
print(Series[Number], Series.__value__[()], Series.__value__[bool])


def report[T: Number, U: (str, bytes) = str](value: T) -> tuple[T, U]:
    return value, 'ms'


item, suffix = report.__type_params__
print(report(7), report.__annotations__['value'] is item)
print(item.__bound__ is Number, suffix.__default__ is str)
