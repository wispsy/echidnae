"""Convert a small sRGB palette to HSV and back."""

from colorsys import hsv_to_rgb, rgb_to_hsv


def palette_row(name, r, g, b):
    h, s, v = rgb_to_hsv(r, g, b)
    rr, gg, bb = hsv_to_rgb(h, s, v)
    return f"{name}: {h:.4f}, {s:.4f}, {v:.4f} -> {rr:.3f}, {gg:.3f}, {bb:.3f}"


print(palette_row("black", 0.0, 0.0, 0.0))
print(palette_row("gray", 0.5, 0.5, 0.5))
print(palette_row("red", 1.0, 0.0, 0.0))
print(palette_row("yellow", 1.0, 1.0, 0.0))
print(palette_row("green", 0.0, 1.0, 0.0))
print(palette_row("cyan", 0.0, 1.0, 1.0))
print(palette_row("blue", 0.125, 0.375, 0.75))
print(palette_row("magenta", 1.0, 0.0, 1.0))
