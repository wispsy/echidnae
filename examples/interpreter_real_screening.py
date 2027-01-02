"""Separate missing, saturated and measurable sensor readings."""

from math import fabs, isfinite, isinf, isnan, trunc

for reading in [float("nan"), float("-inf"), -2.75, -0.0, 3.75]:
    if isnan(reading):
        print("missing")
    elif isinf(reading):
        print("saturated")
    elif isfinite(reading):
        print(trunc(reading), fabs(reading))
