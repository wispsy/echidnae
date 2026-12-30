type Series[T: Number = Number, U: (str, bytes) = str] = tuple[T, U, ...]

Number = int
number, unit = Series.__type_params__

print(number.__bound__ is Number, number.has_default(), unit.__constraints__ == (str, bytes))
print(Series[Number], Series.__value__[()], Series.__value__[bool])
