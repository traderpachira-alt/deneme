"""Procedural pixel-art catapult in a Tiny Swords-like style.

Draws every frame at native resolution (192x192 per frame, like Tiny Swords units),
part by part: each part gets flat fill, auto top-highlight / bottom-shadow and a
2px dark outline. Team colours are swapped per team.

Usage: python3 make_catapult.py <out_dir>
Outputs per team: Catapult_Idle.png, Catapult_Move.png, Catapult_Fire.png, plus Rock.png.
"""
import math
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

F = 192  # frame size
OUTLINE = (22, 28, 46)  # #161c2e

WOOD = dict(base=(208, 152, 98), hi=(233, 188, 127), sh=(155, 114, 96), deep=(128, 89, 83))
WOOD_FAR = dict(base=(155, 114, 96), hi=(178, 132, 102), sh=(128, 89, 83), deep=(100, 70, 70))
IRON = dict(base=(63, 74, 80), hi=(84, 114, 111), sh=(46, 52, 64))
ROCK = dict(base=(152, 142, 132), hi=(187, 174, 147), sh=(104, 98, 104))
ROPE = dict(base=(225, 205, 160), hi=(239, 225, 171), sh=(200, 168, 118))

# (dark, main) taken from the Warrior sprites of each colour; light is derived.
TEAMS = {
    "Blue": ((72, 88, 132), (70, 151, 172)),
    "Red": ((146, 65, 89), (231, 97, 97)),
    "Yellow": ((136, 96, 73), (220, 170, 70)),
    "Purple": ((92, 84, 126), (171, 110, 156)),
    "Black": ((67, 64, 85), (94, 111, 134)),
}


def mix(a, b, t):
    return tuple(int(round(a[i] * (1 - t) + b[i] * t)) for i in range(3))


def team_pal(name):
    dark, main = TEAMS[name]
    return dict(base=main, hi=mix(main, (255, 255, 255), 0.35), sh=dark)


# ---------------------------------------------------------------- helpers
def new_mask():
    return Image.new("L", (F, F), 0)


def shift(mask, dx, dy):
    return ImageChops.offset(mask, dx, dy)


def shade_part(mask, pal, hi_px=2, sh_px=3, outline=True):
    """Return an RGBA layer: outline + fill + top highlight + bottom shadow."""
    layer = Image.new("RGBA", (F, F), (0, 0, 0, 0))
    if outline:
        ol = mask.filter(ImageFilter.MaxFilter(5))  # 2px outline
        layer.paste(OUTLINE + (255,), (0, 0), ol)
    layer.paste(pal["base"] + (255,), (0, 0), mask)
    if hi_px:
        # pixels whose neighbour hi_px above is outside the part
        above = shift(mask, 0, hi_px)
        hi = ImageChops.subtract(mask, above)
        layer.paste(pal["hi"] + (255,), (0, 0), hi)
    if sh_px:
        below = shift(mask, 0, -sh_px)
        sh = ImageChops.subtract(mask, below)
        layer.paste(pal["sh"] + (255,), (0, 0), sh)
    return layer


def poly_beam(p0, p1, w):
    """Polygon for a straight beam of width w from p0 to p1."""
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    L = math.hypot(dx, dy) or 1
    nx, ny = -dy / L * w / 2, dx / L * w / 2
    return [(p0[0] + nx, p0[1] + ny), (p1[0] + nx, p1[1] + ny),
            (p1[0] - nx, p1[1] - ny), (p0[0] - nx, p0[1] - ny)]


def beam(canvas, p0, p1, w, pal, **kw):
    m = new_mask()
    ImageDraw.Draw(m).polygon(poly_beam(p0, p1, w), fill=255)
    canvas.alpha_composite(shade_part(m, pal, **kw))


# ---------------------------------------------------------------- parts
def draw_wheel(canvas, c, r, phase, team, far=False):
    cx, cy = c
    rx, ry = r, int(r * 0.92)
    wood = WOOD_FAR if far else WOOD
    # iron tyre
    m = new_mask()
    ImageDraw.Draw(m).ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=255)
    canvas.alpha_composite(shade_part(m, IRON, hi_px=2, sh_px=2))
    # wooden disc inside the tyre
    m2 = new_mask()
    ImageDraw.Draw(m2).ellipse((cx - rx + 4, cy - ry + 4, cx + rx - 4, cy + ry - 4), fill=255)
    canvas.alpha_composite(shade_part(m2, wood, hi_px=1, sh_px=2, outline=False))
    d = ImageDraw.Draw(canvas)
    # spokes
    for k in range(6):
        a = phase + k * math.pi / 3
        x1 = cx + math.cos(a) * (rx - 5)
        y1 = cy + math.sin(a) * (ry - 5)
        d.line((cx, cy, x1, y1), fill=wood["deep"] + (255,), width=2)
    # inner ring line
    d.ellipse((cx - rx + 4, cy - ry + 4, cx + rx - 4, cy + ry - 4), outline=OUTLINE + (255,), width=1)
    # team hub
    if team is not None:
        m3 = new_mask()
        ImageDraw.Draw(m3).ellipse((cx - 4, cy - 4, cx + 4, cy + 4), fill=255)
        canvas.alpha_composite(shade_part(m3, team, hi_px=1, sh_px=1))


def draw_chassis(canvas, bob):
    y0 = 100 + bob
    # top face (lighter planks), seen slightly from above
    m = new_mask()
    ImageDraw.Draw(m).polygon([(46, y0 + 2), (142, y0 + 2), (148, y0 + 14), (40, y0 + 14)], fill=255)
    canvas.alpha_composite(shade_part(m, dict(base=WOOD["hi"], hi=(244, 206, 150), sh=WOOD["base"]), hi_px=1, sh_px=1))
    d = ImageDraw.Draw(canvas)
    for x in (66, 90, 114):  # plank seams on the top face
        d.line((x, y0 + 4, x - 3, y0 + 13), fill=WOOD["sh"] + (255,), width=1)
    # front face
    m = new_mask()
    ImageDraw.Draw(m).rectangle((40, y0 + 15, 148, y0 + 30), fill=255)
    canvas.alpha_composite(shade_part(m, WOOD, hi_px=2, sh_px=3))
    d = ImageDraw.Draw(canvas)
    d.line((42, y0 + 22, 146, y0 + 22), fill=WOOD["sh"] + (255,), width=1)  # plank seam
    # iron bands
    for x in (52, 134):
        m = new_mask()
        ImageDraw.Draw(m).rectangle((x - 3, y0 + 14, x + 3, y0 + 31), fill=255)
        canvas.alpha_composite(shade_part(m, IRON, hi_px=1, sh_px=1, outline=False))
        d.point((x, y0 + 19), fill=IRON["hi"] + (255,))
        d.point((x, y0 + 26), fill=IRON["hi"] + (255,))


def draw_frame_side(canvas, bob, far):
    """A-frame that holds the stop beam. far=True is the one behind the arm."""
    ox, oy = (5, -7) if far else (0, 0)
    pal = WOOD_FAR if far else WOOD
    apex = (113 + ox, 60 + oy + bob)
    beam(canvas, (94 + ox, 112 + oy + bob), apex, 7, pal)
    beam(canvas, (134 + ox, 112 + oy + bob), apex, 7, pal)
    beam(canvas, (100 + ox, 96 + oy + bob), (128 + ox, 96 + oy + bob), 5, pal)  # brace


def draw_stop_beam(canvas, bob, team):
    """Cross beam (seen end-on) with team-coloured padding."""
    cx, cy = 114, 58 + bob
    m = new_mask()
    ImageDraw.Draw(m).polygon(poly_beam((cx + 3, cy - 6), (cx - 1, cy + 3), 11), fill=255)
    canvas.alpha_composite(shade_part(m, WOOD, hi_px=2, sh_px=2))
    m = new_mask()
    ImageDraw.Draw(m).ellipse((cx - 7, cy - 4, cx + 6, cy + 8), fill=255)
    canvas.alpha_composite(shade_part(m, team, hi_px=2, sh_px=2))
    d = ImageDraw.Draw(canvas)
    d.line((cx - 5, cy + 2, cx + 4, cy + 2), fill=team["sh"] + (255,), width=1)


PIVOT = (92, 104)
ARM_LEN = 60


def arm_end(angle_deg, bob):
    a = math.radians(angle_deg)
    return (PIVOT[0] + math.cos(a) * ARM_LEN, PIVOT[1] + bob - math.sin(a) * ARM_LEN)


def draw_arm(canvas, angle_deg, bob, loaded):
    a = math.radians(angle_deg)
    p0 = (PIVOT[0] - math.cos(a) * 8, PIVOT[1] + bob + math.sin(a) * 8)
    p1 = arm_end(angle_deg, bob)
    beam(canvas, p0, p1, 8, WOOD)
    # bucket: a round bowl on the arm end, opening "up" relative to the arm
    ux, uy = math.cos(a), -math.sin(a)       # along the arm (screen coords)
    nx, ny = uy, -ux                         # perpendicular; pick the side facing up
    if ny > 0:
        nx, ny = -nx, -ny
    bx, by = p1
    r = 10
    bc = (bx + nx * 7, by + ny * 7)          # centre of the bowl rim
    bowl = []
    for k in range(13):
        t = math.pi * k / 12
        bowl.append((bc[0] + r * (math.cos(t) * ux - math.sin(t) * nx),
                     bc[1] + r * (math.cos(t) * uy - math.sin(t) * ny)))
    m = new_mask()
    ImageDraw.Draw(m).polygon(bowl, fill=255)
    canvas.alpha_composite(shade_part(m, dict(base=WOOD["base"], hi=WOOD["hi"], sh=WOOD["deep"]), hi_px=2, sh_px=2))
    d = ImageDraw.Draw(canvas)
    # iron band around the bowl
    mid = [(bc[0] + 0.62 * r * (math.cos(t) * ux - math.sin(t) * nx),
            bc[1] + 0.62 * r * (math.cos(t) * uy - math.sin(t) * ny))
           for t in [math.pi * k / 10 for k in range(2, 9)]]
    d.line(mid, fill=IRON["base"] + (255,), width=2)
    # dark inside of the rim
    d.line(((bc[0] - ux * (r - 2), bc[1] - uy * (r - 2)), (bc[0] + ux * (r - 2), bc[1] + uy * (r - 2))),
           fill=WOOD["deep"] + (255,), width=3)
    if loaded:
        draw_rock(canvas, (bc[0] + nx * 4, bc[1] + ny * 4), 7, 0)


def draw_smear(canvas, a0, a1, bob):
    """White motion smear along the bucket path (Tiny Swords attack style)."""
    if a0 is None:
        return
    lay = Image.new("RGBA", (F, F), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    steps = 10
    pts_out, pts_in = [], []
    for k in range(steps + 1):
        ang = math.radians(a0 + (a1 - a0) * k / steps)
        w = 2 + 8 * k / steps
        for R, arr in ((ARM_LEN + 10 + w / 2, pts_out), (ARM_LEN + 10 - w / 2, pts_in)):
            arr.append((PIVOT[0] + math.cos(ang) * R, PIVOT[1] + bob - math.sin(ang) * R))
    d.polygon(pts_out + pts_in[::-1], fill=(255, 255, 255, 170))
    canvas.alpha_composite(lay)


def draw_rock(canvas, c, r, rot):
    cx, cy = c
    pts = []
    for k in range(7):
        a = rot + k * 2 * math.pi / 7
        rr = r * (0.85 + 0.15 * math.sin(k * 2.3))
        pts.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr * 0.9))
    m = new_mask()
    ImageDraw.Draw(m).polygon(pts, fill=255)
    canvas.alpha_composite(shade_part(m, ROCK, hi_px=2, sh_px=2))
    d = ImageDraw.Draw(canvas)
    d.point((cx + math.cos(rot + 1) * r * 0.3, cy + math.sin(rot + 1) * r * 0.3), fill=ROCK["sh"] + (255,))


def draw_torsion(canvas, bob, team):
    """Rope bundle at the pivot, wrapped with team cloth."""
    cx, cy = PIVOT[0], PIVOT[1] + bob
    m = new_mask()
    ImageDraw.Draw(m).ellipse((cx - 8, cy - 7, cx + 8, cy + 7), fill=255)
    canvas.alpha_composite(shade_part(m, ROPE, hi_px=2, sh_px=2))
    d = ImageDraw.Draw(canvas)
    for k in (-4, 0, 4):
        d.line((cx + k - 2, cy - 6, cx + k + 2, cy + 6), fill=ROPE["sh"] + (255,), width=1)
    m = new_mask()
    ImageDraw.Draw(m).rectangle((cx - 9, cy - 2, cx + 9, cy + 2), fill=255)
    canvas.alpha_composite(shade_part(m, team, hi_px=1, sh_px=1))


def draw_pennant(canvas, bob, t, team):
    """Small team flag on a pole at the rear."""
    px, py = 143, 102 + bob
    beam(canvas, (px, py), (px, py - 50), 4, WOOD_FAR, hi_px=0, sh_px=0)
    top = py - 48
    pts = [(px + 2, top)]
    n = 6
    for k in range(1, n + 1):
        x = px + 2 - k * 4.2
        y = top + 1 + math.sin(t + k * 0.9) * 1.6 * (k / n)
        pts.append((x, y))
    for k in range(n, 0, -1):
        x = px + 2 - k * 4.2
        h = 11 - k * 1.2
        y = top + h + math.sin(t + k * 0.9) * 1.6 * (k / n)
        pts.append((x, y))
    pts.append((px + 2, top + 11))
    m = new_mask()
    ImageDraw.Draw(m).polygon(pts, fill=255)
    canvas.alpha_composite(shade_part(m, team, hi_px=2, sh_px=2))
    m = new_mask()
    ImageDraw.Draw(m).ellipse((px - 3, top - 5, px + 3, top + 1), fill=255)
    canvas.alpha_composite(shade_part(m, dict(base=(233, 188, 127), hi=(255, 236, 170), sh=(190, 140, 80)), hi_px=1, sh_px=1))


def draw_emblem(canvas, bob, team):
    """Team shield on the front face of the chassis."""
    cx, cy = 93, 122 + bob
    pts = [(cx - 7, cy - 7), (cx + 7, cy - 7), (cx + 7, cy + 1), (cx, cy + 8), (cx - 7, cy + 1)]
    m = new_mask()
    ImageDraw.Draw(m).polygon(pts, fill=255)
    canvas.alpha_composite(shade_part(m, team, hi_px=2, sh_px=2))
    d = ImageDraw.Draw(canvas)
    d.line((cx, cy - 5, cx, cy + 5), fill=(239, 225, 171, 255), width=2)
    d.line((cx - 5, cy - 2, cx + 5, cy - 2), fill=(239, 225, 171, 255), width=2)


def shadow(canvas, bob):
    m = new_mask()
    ImageDraw.Draw(m).ellipse((32, 128, 162, 156), fill=255)
    sh = Image.new("RGBA", (F, F), (0, 0, 0, 0))
    sh.paste((20, 40, 30, 70), (0, 0), m)
    canvas.alpha_composite(sh)


# ---------------------------------------------------------------- frame
def render(team_name, arm_angle=168, loaded=True, wheel_phase=0.0, bob=0, flag_t=0.0, smear_from=None):
    team = team_pal(team_name)
    c = Image.new("RGBA", (F, F), (0, 0, 0, 0))
    shadow(c, bob)
    # far wheels (behind the body)
    draw_wheel(c, (66, 118 + bob), 15, wheel_phase, None, far=True)
    draw_wheel(c, (136, 118 + bob), 15, wheel_phase, None, far=True)
    draw_frame_side(c, bob, far=True)
    draw_pennant(c, bob, flag_t, team)
    draw_chassis(c, bob)
    draw_torsion(c, bob, team)
    draw_smear(c, smear_from, arm_angle, bob)
    draw_arm(c, arm_angle, bob, loaded)
    draw_frame_side(c, bob, far=False)
    draw_stop_beam(c, bob, team)
    draw_emblem(c, bob, team)
    # near wheels (wheels do not bob; the body does)
    draw_wheel(c, (60, 134), 16, wheel_phase, team)
    draw_wheel(c, (130, 134), 16, wheel_phase, team)
    return c


def strip(frames):
    s = Image.new("RGBA", (F * len(frames), F), (0, 0, 0, 0))
    for i, fr in enumerate(frames):
        s.alpha_composite(fr, (i * F, 0))
    return s


# arm angle (degrees, 180 = pointing straight back/left, 90 = straight up)
FIRE = [  # (angle, loaded, smear_from)
    (168, True, None), (174, True, None), (150, True, None), (115, True, 160), (80, False, 125),
    (72, False, None), (82, False, None), (110, False, None), (145, False, None), (168, False, None), (168, True, None),
]


def build(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    for team in TEAMS:
        d = os.path.join(out_dir, f"{team} Catapult")
        os.makedirs(d, exist_ok=True)
        idle = [render(team, flag_t=k * math.pi / 2) for k in range(4)]
        move = [render(team, wheel_phase=k * math.pi / 12, bob=k % 2, flag_t=k * math.pi / 2 + 0.6) for k in range(4)]
        fire = [render(team, arm_angle=a, loaded=l, flag_t=i * 0.7, smear_from=sm) for i, (a, l, sm) in enumerate(FIRE)]
        strip(idle).save(os.path.join(d, "Catapult_Idle.png"))
        strip(move).save(os.path.join(d, "Catapult_Move.png"))
        strip(fire).save(os.path.join(d, "Catapult_Fire.png"))
    # projectile: 4 spin frames, 32x32
    rocks = Image.new("RGBA", (32 * 4, 32), (0, 0, 0, 0))
    for k in range(4):
        fr = Image.new("RGBA", (F, F), (0, 0, 0, 0))
        draw_rock(fr, (16, 16), 8, k * math.pi / 2)
        rocks.alpha_composite(fr.crop((0, 0, 32, 32)), (k * 32, 0))
    rocks.save(os.path.join(out_dir, "Rock.png"))


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else "out")
