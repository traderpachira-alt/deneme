import math, sys
# Sheqil logo: one flat tile like the game's, pointy-top rounded hexagon split into colour wedges.
SU, ORMAN, TARLA, TOPRAK = '#0b6fb2', '#088c66', '#d6930b', '#c4560a'
def svg(size_frac, bg, rounded_bg):
    S = 512; cx = cy = S / 2
    R = S * size_frac / 2
    corner = lambda i, r: (cx + r * math.cos(math.radians(60 * i - 30)), cy + r * math.sin(math.radians(60 * i - 30)))
    # rounded hexagon path (same rounding as the game: radius 0.14 of the circumradius)
    pts = [corner(i, R) for i in range(6)]
    rr = R * 0.14
    d = []
    for i in range(6):
        p0, p1, p2 = pts[i - 1], pts[i], pts[(i + 1) % 6]
        def toward(a, b, t):
            L = math.dist(a, b); return (a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L)
        a = toward(p1, p0, rr * 1.15); b = toward(p1, p2, rr * 1.15)
        d.append(('M' if i == 0 else 'L') + f'{a[0]:.2f},{a[1]:.2f} Q{p1[0]:.2f},{p1[1]:.2f} {b[0]:.2f},{b[1]:.2f}')
    hexpath = ' '.join(d) + ' Z'
    # wedge i lies between corner i and i+1: 0 right, 1 lower right, 2 lower left, 3 left, 4 upper left, 5 upper right
    colors = [ORMAN, TARLA, TARLA, TOPRAK, SU, SU]
    big = R * 1.3
    wedges = ''.join(
        f'<polygon points="{cx},{cy} {corner(i, big)[0]:.2f},{corner(i, big)[1]:.2f} {corner(i + 1, big)[0]:.2f},{corner(i + 1, big)[1]:.2f}" fill="{c}" stroke="{c}" stroke-width="1"/>'
        for i, c in enumerate(colors))
    back = ''
    if bg:
        back = f'<rect width="{S}" height="{S}" rx="{S * 0.22 if rounded_bg else 0}" fill="{bg}"/>'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {S} {S}">{back}'
            f'<defs><clipPath id="h"><path d="{hexpath}"/></clipPath></defs>'
            f'<g clip-path="url(#h)">{wedges}</g></svg>')
out = sys.argv[1]
open(f'{out}/icon-full.svg', 'w').write(svg(0.66, '#0b0b0b', False))   # maskable: content inside the safe circle
open(f'{out}/icon-apple.svg', 'w').write(svg(0.76, '#0b0b0b', False))  # iOS home screen: full-bleed, iOS rounds the corners
open(f'{out}/icon-any.svg', 'w').write(svg(0.80, '#0b0b0b', True))     # manifest "any": own rounded square
open(f'{out}/favicon.svg', 'w').write(svg(0.98, None, False))          # browser tab: just the tile
