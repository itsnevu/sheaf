"""Generates the engraving illustrations in public/engravings/.

Style (from the reference engravings): heavy outlines, thin highlight lines, diagonal
hatching that fades across a surface, a hatched ground line with grass tufts, and sparse
stipple. One ink colour only; tone comes from stroke opacity.

    python scripts/engravings.py
"""
import math
import os
import random

INK = "#0b0e14"
W, H = 1536, 1024
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "engravings")


class Svg:
    def __init__(self, title, label, seed):
        self.parts = []
        self.title, self.label = title, label
        self.rnd = random.Random(seed)

    def p(self, d, w=1.0, o=1.0):
        self.parts.append(f'<path d="{d}" stroke="{INK}" stroke-width="{w:.1f}" opacity="{o:.2f}"/>')

    def line(self, x1, y1, x2, y2, w=1.0, o=1.0):
        self.p(f"M{x1:.1f},{y1:.1f}L{x2:.1f},{y2:.1f}", w, o)

    def dot(self, x, y, r, o):
        self.parts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{INK}" opacity="{o:.2f}"/>')

    def poly(self, pts, w=2.4, o=0.92, close=True):
        d = "M" + "L".join(f"{x:.1f},{y:.1f}" for x, y in pts) + ("Z" if close else "")
        self.p(d, w, o)

    def svg(self):
        body = "\n".join(self.parts)
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
            f'fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="{self.label}">\n'
            f"<title>{self.title}</title>\n<g>\n{body}\n</g>\n</svg>\n"
        )

    # ---------------------------------------------------------------- shared motifs

    def ground(self, y=880, x0=250, x1=1290):
        self.line(x0, y, x1, y, 3.0, 1.0)
        n = int((x1 - x0) / 12)
        for i in range(n):
            x = x0 + 12 + i * 12
            t = (x - x0) / (x1 - x0)
            near = 0.2 < t < 0.4
            depth = 28 if near else 20 + 4 * math.sin(t * math.pi)
            o = (0.66 + 0.1 * t) if near else 0.19 + 0.31 * math.sin(t * math.pi)
            self.line(x, y + 5, x - 9, y + 5 + depth, 1.5, o)
        for _ in range(60):
            self.dot(self.rnd.uniform(x0 + 60, x1 - 60), self.rnd.uniform(y + 5, y + 40), self.rnd.uniform(1.0, 1.8), self.rnd.uniform(0.07, 0.49))
        for gx in self.rnd.sample(range(x0 + 120, x1 - 120, 40), 4):
            self.tuft(gx, y, self.rnd.uniform(0.6, 1.0))

    def tuft(self, x, y, s):
        for dx, dy in [(-10, -24), (-3, -30), (6, -26), (14, -18), (-16, -14)]:
            self.p(f"M{x},{y}q{dx * 0.4 * s:.1f},{dy * 0.45 * s:.1f},{dx * s:.1f},{dy * s:.1f}", 2.0, 0.8)

    def hatch_box(self, x0, y0, x1, y1, frac=0.18, o0=0.44, step=7, slope=1.73):
        """Diagonal hatching in the left part of a box, fading to the right."""
        xr = x0 + (x1 - x0) * frac
        n = int((xr - x0 + (y1 - y0) / slope) / step)
        for i in range(n):
            o = o0 * (1 - i / max(1, n)) + 0.06
            xs = x0 + 4 + i * step
            ax, ay = xs, y1 - 4
            bx, by = xs + (y1 - y0 - 8) / slope, y0 + 4
            if bx > xr:
                by = y1 - 4 - (xr - ax) * slope
                bx = xr
            if ax > xr:
                continue
            self.line(ax, ay, bx, by, 1.0, o)

    def block(self, x0, y0, x1, y1, w=2.4, shade=0.18):
        self.poly([(x0, y1), (x1, y1), (x1, y0), (x0, y0)], w)
        self.line(x0 + 8, (y0 + y1) / 2, x1 - 8, (y0 + y1) / 2, 1.2, 0.35)
        self.hatch_box(x0, y0, x1, y1, shade)

    def stipple(self, x0, y0, x1, y1, n):
        for _ in range(n):
            self.dot(self.rnd.uniform(x0, x1), self.rnd.uniform(y0, y1), self.rnd.uniform(1.0, 1.8), self.rnd.uniform(0.08, 0.48))

    def scratches(self, x0, y0, x1, y1, n):
        for _ in range(n):
            x, y = self.rnd.uniform(x0, x1), self.rnd.uniform(y0, y1)
            self.line(x, y, x + self.rnd.uniform(5, 10), y - self.rnd.uniform(3, 6), 1.1, 0.3)

    def sprig(self, x, y, ang, length=110, flip=1):
        ex, ey = x + math.cos(ang) * length, y + math.sin(ang) * length
        self.p(f"M{x:.1f},{y:.1f}Q{(x + ex) / 2 + 20 * flip:.1f},{(y + ey) / 2 - 10:.1f},{ex:.1f},{ey:.1f}", 1.8, 0.85)
        for i in range(1, 6):
            t = i / 6
            px, py = x + (ex - x) * t, y + (ey - y) * t
            for side in (-1, 1):
                a = ang + side * 0.9
                lx, ly = px + math.cos(a) * 18, py + math.sin(a) * 18
                self.p(f"M{px:.1f},{py:.1f}Q{(px + lx) / 2 + side * 6:.1f},{(py + ly) / 2 - 6:.1f},{lx:.1f},{ly:.1f}", 1.4, 0.7)


def ellipse_arc(cx, cy, rx, ry, top=False):
    sweep = 1 if top else 0
    return f"M{cx - rx:.1f},{cy:.1f}A{rx},{ry} 0 0 {sweep} {cx + rx:.1f},{cy:.1f}"


# ==================================================================== objects

def column():
    s = Svg("Classical column engraving", "Engraving of a fluted classical column on a stepped base", 11)
    s.ground()
    s.block(548, 826, 988, 880, 3.2)
    s.poly([(548, 826), (988, 826), (962, 804), (574, 804)], 3.0)
    s.block(600, 776, 936, 804, 3.0)
    s.poly([(600, 776), (936, 776), (916, 760), (620, 760)], 2.8)
    s.p("M649,722H887A19,19,0,0,1,887,760H649A19,19,0,0,1,649,722Z", 3.0)
    s.block(656, 710, 880, 722, 2.6, 0.1)
    # shaft with entasis
    left = [(684 - 16 * math.sin(math.pi * (y - 262) / 896), y) for y in range(262, 711, 8)]
    right = [(1536 - x, y) for x, y in left]
    s.poly(left, 4.0, 1.0, False)
    s.poly(right, 4.0, 1.0, False)
    for k in range(1, 12):
        f = k / 12
        pts = [(lx + (rx - lx) * f, y) for (lx, y), (rx, _) in zip(left, right)]
        o = 0.35 + 0.5 * abs(f - 0.5) * 2 if f > 0.5 else 0.25 + 0.2 * f
        s.poly(pts[2:-2], 1.6 if k % 2 else 1.1, min(0.9, o), False)
    for y in range(290, 690, 11):
        s.line(812 + (y - 290) * 0.01, y + 6, 824 + (y - 290) * 0.01, y, 1.1, 0.35)
        s.line(838 + (y - 290) * 0.01, y + 6, 846 + (y - 290) * 0.01, y, 1.1, 0.35)
    # capital
    s.line(682, 262, 854, 262, 2.2)
    s.line(680, 255, 856, 255, 2.2)
    s.line(678, 248, 858, 248, 2.6)
    s.p("M678,248C668,236 642,222 620,206", 3.4)
    s.p("M858,248C868,236 894,222 916,206", 3.4)
    for cx, sign in ((620, 1), (916, -1)):
        s.p(f"M{cx},{206}a14,14 0 1 {1 if sign > 0 else 0} {14 * sign},16a8,8 0 1 {1 if sign > 0 else 0} {-6 * sign},-10", 2.4, 0.9)
    s.line(620, 206, 916, 206, 3.0)
    s.block(603, 170, 933, 206, 3.2, 0.15)
    s.poly([(603, 170), (933, 170), (911, 152), (625, 152)], 3.0)
    s.stipple(560, 730, 980, 880, 70)
    return s


def arch():
    s = Svg("Stone archway engraving", "Engraving of a classical stone archway with a keystone", 12)
    s.ground()
    for x0 in (486, 936):
        s.block(x0, 846, x0 + 114, 880)
        s.poly([(x0 + 22, 846), (x0 + 92, 846), (x0 + 92, 560), (x0 + 22, 560)])
        for y in range(600, 801, 40):
            s.line(x0 + 22, y, x0 + 92, y, 1.3, 0.55)
            if (y // 40) % 2:
                s.line(x0 + 57, y, x0 + 57, y + 40, 1.1, 0.45)
        s.hatch_box(x0 + 22, 570, x0 + 92, 840, 0.45, 0.5)
        s.block(x0 + 8, 536, x0 + 106, 560, 2.4, 0.1)
        s.scratches(x0 + 26, 600, x0 + 90, 820, 16)
    cx, cy = 768, 536
    s.p(f"M508,536A260,260 0 0 1 1028,536", 2.6, 0.95)
    s.p(f"M578,536A190,190 0 0 1 958,536", 2.4, 0.9)
    s.p(f"M518,536A250,250 0 0 1 1018,536", 1.2, 0.35)
    for i in range(17):
        a = math.pi - i * math.pi / 16
        if i == 8:
            continue
        s.line(cx + 190 * math.cos(a), cy - 190 * math.sin(a), cx + 260 * math.cos(a), cy - 260 * math.sin(a), 1.6, 0.7)
    s.poly([(747, 347), (789, 347), (806, 265), (730, 265)], 2.4, 0.95)
    for i in range(32):
        a = math.pi - i * (math.pi / 2) / 32
        r0, r1 = 200, 250
        s.line(cx + r0 * math.cos(a), cy - r0 * math.sin(a), cx + r1 * math.cos(a + 0.08), cy - r1 * math.sin(a + 0.08), 1.0, 0.38 - i * 0.009)
    s.scratches(560, 300, 1000, 520, 30)
    s.stipple(470, 290, 1080, 840, 40)
    return s


def scales():
    s = Svg("Balance scale engraving", "Engraving of a balance scale weighing coins against a signed contract", 13)
    s.ground()
    s.block(578, 844, 958, 880)
    s.block(638, 814, 898, 844)
    s.p("M746,814C742,700,748,500,752,300", 2.4, 0.95)
    s.p("M790,814C794,700,788,500,784,300", 2.4, 0.95)
    for x in (758, 768, 778):
        s.line(x, 794, x, 330, 1.3, 0.55)
    for y in range(330, 790, 8):
        s.line(748, y, 761.4, y - 8.5, 1.0, 0.42)
    s.poly([(728, 300), (808, 300), (798, 278), (738, 278)])
    s.parts.append(f'<circle cx="768" cy="330" r="14" stroke="{INK}" stroke-width="2.4" opacity="0.95"/>')
    s.parts.append(f'<circle cx="768" cy="330" r="5" fill="{INK}" opacity="0.9"/>')
    s.poly([(438.8, 300), (1097.2, 346), (1097.2, 360), (438.8, 314)], 2.4, 0.95)
    s.line(458.8, 309, 1077.2, 355, 1.1, 0.35)
    for (px, py, pan_y) in ((438.8, 316, 555), (1097.2, 362, 616)):
        s.parts.append(f'<circle cx="{px}" cy="{py - 9}" r="9" stroke="{INK}" stroke-width="2.2" opacity="0.9"/>')
        for dx in (-100, 0, 100):
            n = 22
            for i in range(n):
                y0 = py + (pan_y - py) * i / n
                y1 = py + (pan_y - py) * (i + 0.6) / n
                x0 = px + dx * i / n
                x1 = px + dx * (i + 0.6) / n
                s.line(x0, y0, x1, y1, 1.4, 0.7)
        s.p(ellipse_arc(px, pan_y, 120, 34), 2.4, 0.95)
        s.p(ellipse_arc(px, pan_y, 120, 12), 2.0, 0.85)
        s.p(ellipse_arc(px, pan_y, 120, 12, True), 1.2, 0.35)
        for i in range(17):
            x = px - 107 + i * 13.3
            dy = 34 * math.sqrt(max(0, 1 - ((x - px) / 120) ** 2))
            s.line(x, pan_y + dy * 0.45 + 6, x - 6, pan_y + dy * 0.45 + 16, 1.1, 0.49 - i * 0.014)
    for k in range(4):
        y = 549 - k * 9
        s.p(ellipse_arc(438.8, y - 9, 44, 10), 1.8, 0.85)
        s.line(394.8, y, 394.8, y - 9, 1.8, 0.85)
        s.line(482.8, y, 482.8, y - 9, 1.8, 0.85)
    s.p(ellipse_arc(438.8, 513, 44, 10, True), 1.6, 0.8)
    s.poly([(1041, 606), (1137, 572), (1163, 584), (1067, 618)], 2.0, 0.9)
    for k in range(3):
        s.line(1061 + 8 * k, 602 - 8 * k, 1127 + 8 * k, 576 - 8 * k, 1.1, 0.4)
    s.scratches(730, 340, 820, 780, 26)
    s.stipple(430, 230, 1160, 850, 40)
    return s


def urn():
    s = Svg("Stone urn engraving", "Engraving of a classical stone urn with laurel sprigs on a plinth", 14)
    s.ground()
    s.block(598, 846, 938, 880)
    s.block(648, 806, 888, 846)
    prof = [(814, 806), (808, 792), (802, 776), (812, 746), (864, 686), (898, 606), (896, 516), (860, 426), (828, 376), (820, 336), (838, 306), (842, 286)]
    def smooth(pts):
        d = f"M{pts[0][0]},{pts[0][1]}"
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            d += f"C{x0},{(y0 + y1) / 2} {x1},{(y0 + y1) / 2} {x1},{y1}"
        return d
    s.p(smooth(prof), 2.6, 0.95)
    s.p(smooth([(1536 - x, y) for x, y in prof]), 2.6, 0.95)
    s.p(ellipse_arc(768, 286, 74, 14), 2.4, 0.95)
    s.p(ellipse_arc(768, 286, 74, 14, True), 2.0, 0.85)
    for y, rx in ((792, 40), (776, 34), (746, 44), (376, 60), (336, 52)):
        s.p(ellipse_arc(768, y, rx, rx * 0.16), 1.6, 0.75)
    for k in range(11):
        f = (k - 5) / 5
        pts = []
        for y in range(408, 697, 12):
            half = 130 * math.sin(math.pi * (y - 380) / 340) ** 0.6
            pts.append((768 + f * half, y))
        s.poly(pts, 1.3, 0.55, False)
    for y in range(410, 740, 8):
        half = 130 * math.sin(math.pi * max(0.01, min(0.99, (y - 380) / 380))) ** 0.6
        s.line(768 - half + 4, y, 768 - half * 0.45, y - 24, 1.0, 0.42)
    for sign in (-1, 1):
        x0 = 768 + 124 * sign
        s.p(f"M{x0},506C{x0 + 66 * sign},476,{x0 + 66 * sign},371,{768 + 55 * sign},351", 2.4, 0.95)
        s.p(f"M{x0},480C{x0 + 44 * sign},460,{x0 + 44 * sign},377,{768 + 55 * sign},365", 2.2, 0.9)
        s.sprig(768 + 20 * sign, 282, -math.pi / 2 - sign * 0.95, 110, sign)
    s.scratches(650, 410, 880, 700, 30)
    s.stipple(500, 240, 1060, 840, 40)
    return s


def hourglass():
    s = Svg("Hourglass engraving", "Engraving of an hourglass between two turned posts, sand running", 15)
    s.ground()
    s.block(560, 846, 976, 880)
    s.block(600, 820, 936, 846, 2.4, 0.12)
    s.block(600, 212, 936, 240, 2.4, 0.12)
    s.poly([(580, 212), (956, 212), (936, 194), (600, 194)], 2.6)
    for x in (632, 904):
        s.p(f"M{x - 12},820C{x - 18},700,{x - 4},640,{x - 10},520C{x - 16},400,{x - 2},330,{x - 12},240", 2.6, 0.95)
        s.p(f"M{x + 12},820C{x + 18},700,{x + 4},640,{x + 10},520C{x + 16},400,{x + 2},330,{x + 12},240", 2.6, 0.95)
        for y in range(260, 810, 9):
            s.line(x - 10, y + 6, x + 2, y - 2, 1.0, 0.35)
        for y in (300, 520, 760):
            s.p(ellipse_arc(x, y, 18, 4), 1.8, 0.8)
    # glass
    s.p("M672,240C672,400,760,470,760,530C760,590,672,660,672,820", 2.4, 0.95)
    s.p("M864,240C864,400,776,470,776,530C776,590,864,660,864,820", 2.4, 0.95)
    s.p("M686,250C690,380,752,450,756,520", 1.2, 0.35)
    # sand: upper pile and falling stream and lower mound
    s.p("M700,420C730,440,806,440,836,420", 1.6, 0.7)
    for i in range(240):
        y = s.rnd.uniform(422, 515)
        half = 90 * (1 - (y - 422) / 100) + 6
        s.dot(768 + s.rnd.uniform(-half, half), y, s.rnd.uniform(0.9, 1.6), s.rnd.uniform(0.3, 0.7))
    for y in range(532, 760, 5):
        s.dot(768 + s.rnd.uniform(-1.2, 1.2), y, 1.0, 0.7)
    s.p("M688,810C720,740,816,740,848,810", 2.0, 0.85)
    for i in range(320):
        y = s.rnd.uniform(752, 816)
        half = 80 * (y - 745) / 70 + 6
        s.dot(768 + s.rnd.uniform(-half, half), y, s.rnd.uniform(0.9, 1.6), s.rnd.uniform(0.3, 0.75))
    s.scratches(580, 200, 950, 840, 18)
    s.stipple(470, 200, 1060, 850, 30)
    return s


def shield():
    s = Svg("Shield engraving", "Engraving of a heater shield with a central boss resting on a stone base", 16)
    s.ground()
    s.block(586, 830, 950, 880)
    out = "M768,812C640,760,602,640,602,520L602,300C680,280,720,262,768,240C816,262,856,280,934,300L934,520C934,640,896,760,768,812Z"
    s.p(out, 3.2, 0.95)
    inner = "M768,786C660,740,628,632,628,520L628,318C694,300,730,286,768,268C806,286,842,300,908,318L908,520C908,632,876,740,768,786Z"
    s.p(inner, 1.6, 0.7)
    s.line(768, 268, 768, 786, 1.6, 0.6)
    s.line(628, 470, 908, 470, 1.6, 0.6)
    for x in range(636, 766, 7):
        top = 320 + (x - 628) * -0.05
        s.line(x, 462, x + 30, top + 140, 1.0, 0.45 - (x - 636) / 400)
    for y in range(480, 780, 7):
        w = 140 * (1 - ((y - 470) / 330) ** 2)
        s.line(768, y, 768 + w, y - 20, 1.0, 0.35)
    s.parts.append(f'<circle cx="768" cy="470" r="38" stroke="{INK}" stroke-width="2.6" opacity="0.95"/>')
    s.parts.append(f'<circle cx="768" cy="470" r="22" stroke="{INK}" stroke-width="1.6" opacity="0.7"/>')
    for a in range(0, 360, 12):
        r = math.radians(a)
        s.line(768 + 24 * math.cos(r), 470 + 24 * math.sin(r), 768 + 36 * math.cos(r), 470 + 36 * math.sin(r), 1.0, 0.45)
    for x in range(620, 920, 34):
        s.parts.append(f'<circle cx="{x}" cy="{300 + abs(x - 768) * 0.25:.1f}" r="3" stroke="{INK}" stroke-width="1.4" opacity="0.8"/>')
    s.sprig(700, 820, -math.pi * 0.75, 120, -1)
    s.sprig(836, 820, -math.pi * 0.25, 120, 1)
    s.scratches(640, 330, 900, 760, 24)
    s.stipple(520, 230, 1020, 850, 40)
    return s


def stair():
    s = Svg("Stepped stair engraving", "Engraving of four stone steps rising to a plinth, each step heavier than the last", 17)
    s.ground()
    x0, base = 470, 880
    for i in range(4):
        x1 = 1066 - i * 0
        y1 = base - (i + 1) * 70
        xa = x0 + i * 120
        s.block(xa, y1, x1, y1 + 70, 2.8, 0.12 + 0.06 * i)
        s.poly([(xa, y1), (x1, y1), (x1 - 18, y1 - 14), (xa + 18, y1 - 14)], 2.2, 0.85)
        for k in range(0, int((x1 - xa) / 14)):
            s.line(xa + 20 + k * 14, y1 - 2, xa + 28 + k * 14, y1 - 12, 1.0, 0.18 + 0.1 * i)
    s.block(950, 330, 1066, 600, 2.8, 0.3)
    s.poly([(950, 330), (1066, 330), (1050, 314), (966, 314)], 2.2, 0.85)
    s.sprig(1008, 314, -math.pi / 2 - 0.4, 120, -1)
    s.sprig(1008, 314, -math.pi / 2 + 0.4, 120, 1)
    s.scratches(500, 330, 1060, 860, 30)
    s.stipple(450, 300, 1100, 860, 50)
    return s


def wreath():
    s = Svg("Laurel wreath engraving", "Engraving of a laurel wreath tied with a ribbon above a stone ledge", 18)
    s.ground()
    s.block(600, 846, 936, 880)
    cx, cy, r = 768, 520, 230
    for side in (-1, 1):
        for i in range(15):
            a0 = math.pi / 2 + side * (0.25 + i * 0.17)
            px, py = cx + r * math.cos(a0), cy + r * math.sin(a0)
            a1 = math.pi / 2 + side * (0.25 + (i + 1) * 0.17)
            qx, qy = cx + r * math.cos(a1), cy + r * math.sin(a1)
            s.line(px, py, qx, qy, 2.2, 0.9)
            for off in (-1, 1):
                ang = a0 + side * math.pi / 2 + off * 0.55
                lx, ly = px + math.cos(ang) * 34, py + math.sin(ang) * 34
                mx, my = (px + lx) / 2 + off * 8, (py + ly) / 2 - 6
                s.p(f"M{px:.1f},{py:.1f}Q{mx:.1f},{my:.1f},{lx:.1f},{ly:.1f}Q{mx + 10 * off:.1f},{my + 6:.1f},{px:.1f},{py:.1f}", 1.6, 0.85)
                s.line(px, py, (px + lx) / 2, (py + ly) / 2, 1.0, 0.4)
    s.p("M740,760C720,790,700,820,690,846", 2.0, 0.9)
    s.p("M796,760C816,790,836,820,846,846", 2.0, 0.9)
    s.poly([(744, 742), (792, 742), (800, 768), (736, 768)], 2.2, 0.9)
    for x in range(744, 792, 6):
        s.line(x, 766, x + 6, 744, 1.0, 0.4)
    s.stipple(500, 260, 1040, 850, 40)
    return s


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name, fn in [("column", column), ("arch", arch), ("scales", scales), ("urn", urn),
                     ("hourglass", hourglass), ("shield", shield), ("stair", stair), ("wreath", wreath)]:
        with open(os.path.join(OUT, f"{name}.svg"), "w", encoding="utf8") as f:
            f.write(fn().svg())
        print("wrote", name)
