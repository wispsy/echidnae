"""Locate periodic departures without building a timetable list."""

departures = range(6, 24, 3)
for hour in (6, 13, 21):
    if departures.count(hour):
        print(hour, departures.index(hour))
    else:
        print(hour, "no departure")

print(range(12, -1, -3).index(3))
print(range(10**50).index(10**50 - 1) == 10**50 - 1)
