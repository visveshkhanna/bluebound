# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "pillow"]
# ///
"""Build the two skinned meshes and flank map for each shark. Run with uv run scripts/sharks.py."""
import io
import json
import math
import struct
from bisect import bisect_right
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import zoom

pi = math.pi
sin, cos = math.sin, math.cos
out = Path(__file__).resolve().parents[1] / 'public/life/sharks'

# Sections in thousandths of total length: distance aft, half beam, crown, belly.
sections = {
    'white': [
        (0, 0, -8, -8), (4, 9, -2, -14), (18, 20, 7, -24), (44, 36, 21, -33),
        (72, 49, 35, -40), (80, 52, 38, -54), (106, 60, 48, -66), (141, 68, 60, -75), (175, 75, 69, -81),
        (245, 85, 83, -89), (316, 91, 94, -94), (390, 87, 93, -88), (490, 74, 84, -72),
        (590, 60, 69, -57), (690, 42, 52, -37), (790, 24, 33, -17), (868, 15, 24, -8),
        (895, 14, 25, -9), (929, 10, 18, -4), (944, 2, 11, 7)],
    'tiger': [
        (0, 0, -6, -6), (.3, 12, -3, -9), (1.5, 26, .5, -13), (5, 41, 5, -18),
        (12, 53, 11, -22), (24, 61, 17, -26),
        (40, 66, 23, -31), (48, 68, 26, -43), (65, 71, 32, -52), (115, 79, 50, -66), (178, 89, 71, -81),
        (265, 94, 87, -93), (323, 91, 91, -91), (430, 77, 79, -78), (550, 53, 55, -54),
        (655, 32, 35, -32), (732, 18, 20, -17), (781, 12, 16, -11), (813, 9, 16, -9), (850, 2, 16, 10)],
    'reef': [
        (0, 0, -5, -5), (3, 12, -1, -10), (16, 26, 6, -16), (40, 38, 14, -23),
        (63, 45, 22, -28), (71, 47, 25, -39), (85, 50, 29, -44), (130, 56, 43, -52), (198, 62, 60, -62),
        (284, 66, 72, -68), (365, 62, 75, -66), (464, 52, 64, -54), (581, 38, 46, -35),
        (665, 26, 31, -22), (751, 13, 18, -12), (790, 10, 17, -10), (837, 2, 15, 10)],
    'leopard': [
        (0, .3, -6, -6.3), (5, 17, -2, -12), (19, 30, 4, -17), (40, 39, 11, -21),
        (60, 44, 17, -24), (67, 45, 19, -32), (80, 47, 23, -36), (130, 51, 36, -43), (208, 53, 50, -49),
        (300, 52, 56, -53), (400, 46, 53, -47), (515, 36, 43, -33), (630, 25, 28, -20),
        (740, 15, 16, -13), (790, 10, 14, -11), (841, 1, 13, 9)]
}

# Lip, jaw hinge, eye (station, polar angle, radius), first gill and gill spacing.
features = {
    'white': (72, 159, 98, 1.47, 5.65, 217, 14),
    'tiger': (40, 134, 69, 1.36, 5.4, 194, 13),
    'reef': (63, 129, 90, 1.43, 5.9, 191, 12),
    'leopard': (60, 101, 81, 1.32, 6.1, 174, 12),
}

coats = {
    'white': ((48, 52, 54), (84, 90, 93)),
    'tiger': ((43, 50, 48), (92, 98, 92)),
    'reef': ((48, 51, 49), (96, 95, 85)),
    'leopard': ((123, 113, 94), (175, 163, 139)),
}


def smooth(a, b, x):
    q = np.clip((x-a)/(b-a), 0, 1)
    return q*q*(3-2*q)


def gill_limits(kind, i):
    if kind == 'white':
        return .99+.029*i, 2.13+.039*i
    return 1.16+.035*i, 2.02+.051*i


def gill_curve(gill, spacing, i, u):
    return gill+i*spacing-3.3*np.sin(pi*u)+u*(12-i*1.18)+.93*np.sin(8*u+i)


def labial_angle(t, hinge):
    u = smooth(65, hinge, t)
    return 1.79+.07*u+.11*u**3


def paint(kind):
    rng = np.random.default_rng(768)
    h, w = 768, 1536
    t = np.arange(w)[None, :] / w * 1000
    a = np.arange(h)[:, None] / h * 2*pi - pi
    def noise(n):
        return zoom(rng.normal(size=(n, n*2)), h/n, order=2)
    cloud, mottle, grit = noise(25), noise(102), noise(361)
    v = np.cos(a)
    _, hinge, eye, polar, radius, gill, spacing = features[kind]
    angle = np.abs(a)
    height = v + .038*cloud + .018*mottle + .009*grit
    pos = t + 1.9*cloud + .8*mottle
    back, side = map(np.array, coats[kind])
    skin = back + (side-back)*smooth(1 if kind == 'leopard' else .78, -.37, height)[..., None]
    line = -.30 + .17*np.cos(t*.025)*np.exp(-t*.003)
    width = .42
    alpha = np.ones_like(height)
    if kind == 'white':
        line = np.interp(t, [0, 50, 100, 155, 220, 290, 329, 438, 488, 605, 733, 820, 920],
                          [-.25, -.35, -.28, -.38, -.26, -.06, -.12, -.28, -.19, -.32, -.38, -.25, 0])
        height += .05*cloud + .045*mottle + .029*grit
        width = .052
    if kind == 'tiger':
        line = np.interp(t, [0, 42, 88, 160, 300, 730], [-.48, -.15, -.18, -.31, -.41, -.27])
        width = .12 + .24*smooth(85, 252, t)
        phase = pos*.294 + 1.1*np.sin(1.2*a+t*.081) + v*2 + .44*cloud
        bars = smooth(-.28, .86, np.cos(phase) + .2*mottle + .18*cloud)
        bouts = smooth(-.61, .43, .74 + .50*cloud + .22*mottle)
        blotches = smooth(.47, 1.65, cloud+.46*mottle)*smooth(440, 133, t)
        pigment = np.maximum(bars*bouts*smooth(85, 197, t), blotches*smooth(41, 106, t)*.72)
        alpha -= .84*pigment*smooth(-.58, .05, height)*smooth(1.18, .68, v)
    if kind == 'leopard':
        line = -.55
        bands = (pos + np.sin(t*.041)*4)*2*pi/81
        saddle = (np.sin(bands*.5)/.79)**2 + ((1-height)/.99)**2
        dot = (np.cos(bands*.5)/.50)**2 + ((height+.08)/.30)**2
        spots = np.minimum(saddle, dot)
        small = (np.sin(bands*1.67+a)/.51)**2 + (np.cos(a*7+.2*cloud)/.60)**2
        ink = np.maximum(smooth(1.16, .82, spots)*(.58+.26*smooth(.42, .9, spots)), .55*smooth(1.2, .6, small))
        skin *= 1-(ink*smooth(38, 107, t))[..., None]
    skin += (np.array([225, 222, 212])-skin)*smooth(line+width, line-width, height)[..., None]
    skin = side + (skin-side)*smooth(0, 5, t)[..., None]
    # Blotches on a dark coat stand out less than on a sandy one.
    skin += (min(1, back.mean()/80)*(7*cloud + 5*mottle + 5*grit + rng.normal(0, 3.6, height.shape)))[..., None]
    # Shallow hollows around the orbit and in the branchial folds.
    orbit = ((t-eye)/(radius*2.6))**2 + ((angle-polar)/.21)**2
    skin *= (1-.29*np.exp(-orbit) + .05*np.exp(-orbit*.5))[..., None]
    for i in range(5):
        top, bottom = gill_limits(kind, i)
        u = np.clip((angle-top)/(bottom-top), 0, 1)
        crease = t-gill_curve(gill, spacing, i, u)
        fold = -.22*np.exp(-((crease-2)/4.1)**2)+.063*np.exp(-((crease+4)/3.4)**2)
        skin *= (1 + fold*np.sin(pi*u)**.65)[..., None]
    if kind == 'tiger':
        # The upper labial furrow runs forward from the mouth corner.
        line = angle-labial_angle(t, hinge)-.004*mottle
        furrow = .36*np.exp(-(line/.015)**2)-.21*np.exp(-((line-.037)/.026)**2)
        skin *= (1-furrow*smooth(63, 91, t)*smooth(145, 131, t))[..., None]
    # Lateral line, healed nicks and pores around the snout.
    skin -= (9*np.exp(-((v-.10-.08*np.sin(t/91))/.017)**2)*smooth(260, 410, t))[..., None]
    image = Image.fromarray(np.clip(skin, 0, 255).astype('uint8'))
    draw = ImageDraw.Draw(image, 'RGBA')
    for sign in [-1, 1]:
        for i in range(12 if kind == 'white' else 5):
            x = rng.uniform(178, 310) if i < 3 else rng.uniform(190, 954)
            y = h/2+sign*rng.uniform(84, 211)
            dx, dy, bow = rng.uniform(9, 69), rng.uniform(-34, 34), rng.uniform(-10, 10)
            points = [(x+dx*u, y+dy*u+bow*sin(pi*u)+rng.normal(0, .34)) for u in np.linspace(0, 1, 21)]
            draw.line(points, (59, 48, 37, 41), 3)
            draw.line(points[3:-2], (232, 214, 191, 87), 1)
        for _ in range(370):
            x = rng.uniform(10, eye*1.54)
            y = h/2+sign*rng.uniform(126, 341)
            draw.point((x, y), (34, 27, 23, rng.integers(70, 202)))
    stream = io.BytesIO()
    image.paste('white', (1460, 0, w, h))
    if kind == 'tiger':
        alpha[:, 1460:] = 1
        image.putalpha(Image.fromarray((alpha*255).astype('uint8')))
        image.save(stream, 'PNG')
    else:
        image.save(stream, 'JPEG', quality=92)
    return stream.getvalue()


def lerp(a, b, f):
    return a + (b-a)*f


def blend(a, b, f):
    return {k: lerp(a.get(k, 0), b.get(k, 0), f) for k in a.keys() | b.keys()}


def ramp(a, b, x):
    u = min(1, max(0, (x-a)/(b-a)))
    return u*u*(3-2*u)


def unit(x):
    return x / max(1e-10, np.linalg.norm(x))


class Shark:
    def __init__(self, kind, near):
        self.kind, self.near = kind, near
        self.lip, self.hinge, self.eye, self.angle, self.radius, self.gill, self.spacing = features[kind]
        self.back, self.side = map(np.array, coats[kind])
        data = np.array(sections[kind])
        self.shape = PchipInterpolator(data[:, 0], data[:, 1:])
        self.positions, self.uv, self.colours, self.skin, self.triangles = [], [], [], [], []
        self.joints = [('root', -1, 0, 0, 500), ('head', 0, 0, 0, 232),
                       ('jaw', 1, 0, -24, self.hinge), ('snout', 1, 0, -24, self.hinge),
                       ('gills', 0, 0, 0, 225)]
        w, top, bottom = self.shape(self.gill+55)
        for sign in [-1, 1]:
            self.joints.append(('fin'+str(sign), 0, sign*w*.8, bottom*.55, self.gill+65))
        self.spine = [325, 405, 485, 565, 640, 710, 773, 834, 899, 957]
        for i, t in enumerate(self.spine):
            self.joints.append(('tail'+str(i+1), 6+i if i else 0, 0, 0, t))
        self.lower = len(self.joints)
        self.upper = self.lower + 1
        for name, parent in [('lower', 2), ('upper', 3)]:
            self.joints.append((name, parent, 0, -24, self.hinge))
        self.body()
        self.mouth()
        self.details()
        self.fins()

    def vertex(self, p, weights, colour=255, uv=(.968, .5)):
        self.positions.append(p)
        self.skin.append(weights)
        self.colours.append(np.broadcast_to(colour, 3))
        self.uv.append(uv)
        return len(self.positions)-1

    def grid(self, rows, reverse=False):
        for row, nxt in zip(rows, rows[1:]):
            for a, b, c, d in zip(row, row[1:], nxt, nxt[1:]):
                self.triangles.extend(((a, c, b), (b, c, d)) if reverse else ((a, b, c), (b, d, c)))

    def weight(self, t):
        if t < 240:
            return {1: 1-ramp(158, 238, t), 0: ramp(158, 238, t)}
        i = min(len(self.spine)-1, max(0, bisect_right(self.spine, t+36)-1))
        end = self.spine[i+1] if i+1 < len(self.spine) else 1001
        f = ramp(self.spine[i]-36, end-36, t)
        return {6+i if i else 0: 1-f, 7+i: f}

    def cut(self, t):
        u = min(1, max(0, (t-self.lip)/(self.hinge-self.lip)))
        sweep = {'white': 1.27, 'tiger': 1.18, 'reef': 1.09, 'leopard': .84}[self.kind]
        return pi-sweep*math.sqrt(u*(2-u))

    def surface(self, t, a):
        w, top, bottom = self.shape(t)
        mid, depth = (top+bottom)/2, (top-bottom)/2
        x, y = w*sin(a), mid+depth*cos(a)
        if t < self.hinge:
            # The snout overhangs the chin. The mouth corners sweep back up the cheek.
            q = ramp(self.lip, self.hinge, t)
            lip = lerp(self.shape(self.lip)[2], mid+depth*cos(self.cut(t)), q)
            lip += 5*sin(pi*q)**2*q
            if t >= self.lip and a <= self.cut(t):
                y = lerp(top, lip, (1-cos(a))/(1-cos(self.cut(t))))
            elif t >= self.lip:
                y = lerp(lip, bottom, (cos(a)-cos(self.cut(t)))/(-1-cos(self.cut(t))))
            brow = math.exp(-((t-self.eye)/18)**2 - ((a-self.angle+.18)/.17)**2)
            x += 1.35*brow*ramp(0, 20, t)
            if self.kind == 'tiger':
                groove = (a-labial_angle(t, self.hinge))/.074
                x -= 1.1*math.exp(-groove**2)*ramp(67, 94, t)*ramp(self.hinge, 118, t)
        return np.array([x, y, 500-t])

    def rim(self, t, bottom):
        u = (t-self.lip)/(self.hinge-self.lip)
        power = ramp(1, .53, u)
        p = self.surface(t, self.cut(t))
        p[1] += (-1 if bottom else 1)*.18*power
        if bottom:
            p[2] -= 2.5*power
        return p, blend({1: 1}, {2 if bottom else 3: 1}, power)

    def body(self):
        n, m = (32, 14) if self.near else (10, 5)
        last = sections[self.kind][-1][0]
        ts = [*(self.lip*np.linspace(0, 1, 27 if self.near else 8, endpoint=False)**1.4),
              *[self.lip+(self.hinge-self.lip)*(1-cos(u)) for u in np.linspace(0, pi/2, n, endpoint=False)],
              *np.linspace(self.hinge, last, 121 if self.near else 34)]
        for side in [-1, 1]:
            for bottom in [False, True]:
                rows = []
                for t in ts:
                    if bottom and t < self.lip:
                        continue
                    cut = self.cut(t)
                    row = []
                    for u in np.linspace(0, 1, (m if bottom else n)+1):
                        a = lerp(cut, pi, u) if bottom else cut*u
                        p = self.surface(t, a)
                        weights = self.weight(t)
                        if t <= self.hinge and t >= self.lip:
                            edge, weights = self.rim(t, bottom)
                            fraction = u if bottom else 1-u
                            f = ramp(.54 if bottom else .34, 0, fraction)
                            p += (edge-self.surface(t, cut))*f
                            if bottom:
                                p[2] -= (1-f)*2.5*ramp(self.hinge, self.lip, t)
                                p[1] -= (1-f)*.18*ramp(self.lip+8, self.lip, t)
                            weights = blend(self.weight(t), weights, 1 if bottom else f)
                            p[1] += (1 if bottom else -1)*2.6*ramp(self.hinge, self.hinge-33, t)*f*ramp(self.lip, self.lip+5, t)*sin(pi*f)
                        if bottom:
                            chin = ramp(0, .65, u)*ramp(self.hinge+78, self.hinge-29, t)
                            weights = blend(weights, {2: 1}, chin)
                            p[0] += 3.8*sin(pi*u)*ramp(self.lip, self.lip+16, t)*ramp(self.hinge+12, self.hinge-30, t)
                        elif t < self.lip:
                            f = ramp(self.lip-36, self.lip, t)*ramp(.68, 1, u)
                            p[1] += .18*f
                            weights = blend(weights, {3: 1}, f)
                        if self.gill-24 < t < self.gill+91:
                            weights = blend(weights, {4: 1}, ramp(self.gill-24, self.gill-3, t) *
                                            ramp(self.gill+91, self.gill+64, t)*ramp(.65, 1.01, a)*ramp(2.59, 2.28, a))
                        p[0] *= side
                        crease = ramp(self.hinge+12, self.hinge-9, t)*ramp(self.lip-5, self.lip+6, t)
                        edge_tone = 1-.61*crease*math.exp(-((a-cut)/.063)**2)
                        row.append(self.vertex(p, weights, 255*edge_tone, uv=(t/1000, .5+side*a/(2*pi))))
                    rows.append(row)
                self.grid(rows, side == -1)

    def mouth(self):
        n = 32 if self.near else 10
        for side in [-1, 1]:
            corners = []
            for bottom in [False, True]:
                direction = 1 if bottom else -1
                rows = []
                for theta in np.linspace(0, pi/2, n+1):
                    t = self.lip + (self.hinge-self.lip)*(1-cos(theta))
                    p, weights = self.rim(t, bottom)
                    p[0] *= side
                    inside = np.array([-side*sin(theta), 0, -cos(theta)])
                    target = np.array([0, -17, 500-self.hinge-46])
                    row = []
                    fold = .86*sin(45*theta)+.58*sin(27*theta)
                    fade = ramp(pi/2, 1.08, theta)
                    gum = np.array([181, 119, 112])*(.81+.21*fold)
                    for offset, thick, colour in [(0, 0, [78, 72, 68]), (2, 1.3, [67, 55, 51]),
                                                  (4, 1.5, gum*.54), (6, 2.7+fold*.85, gum),
                                                  (9, 3.8+fold, gum*1.05), (13, 1.3, gum*.61)]:
                        q = p + inside*offset*fade
                        q[1] += direction*thick*fade
                        row.append(self.vertex(q, weights, colour, (.968, 1-.52*offset/13)))
                    for u in np.linspace(0, 1, 18 if self.near else 4):
                        q = lerp(p+inside*14*fade, target, u)
                        q[1] -= direction*(7*sin(pi*u)+1.7*sin(37*u)*(1-u))*fade
                        q[1] += 5*sin(pi*u)*sin(2*theta)
                        q[2] -= 12*ramp(.95, pi/2, theta)*sin(pi*u)
                        q[0] *= 1+.24*sin(pi*u)
                        q[1] -= direction*13*cos(theta)*sin(pi*u)
                        colour = np.array([122, 76, 70])*(1-.97*ramp(0, .56, u))*(.25+.75*fade)*(.87+.11*sin(37*u))
                        row.append(self.vertex(q, blend(weights, {1: 1}, u), colour, (.968, .42*ramp(.44, 0, u)*fade)))
                    rows.append(row)
                self.grid(rows, side == direction)
                corners.append([row[2] for row in rows[round(n*.69):]])
                if self.near:
                    self.teeth(side, bottom)

            # The folded lining in the mouth corners stretches between the two gums.
            rows = []
            for i, (upper, lower) in enumerate(zip(*corners)):
                fold = i/(len(corners[0])-1)
                row = []
                for v in np.linspace(0, 1, 11 if self.near else 4):
                    p = lerp(self.positions[upper], self.positions[lower], v)
                    depth = (1-fold)*sin(pi*v)
                    p[0] -= side*depth*(13+1.4*sin(8*pi*v))
                    p[2] -= 15*depth
                    weights = blend(self.skin[upper], self.skin[lower], v)
                    colour = np.array([161, 105, 95])*(.72+.15*sin(8*pi*v))*(1-.86*depth)
                    row.append(self.vertex(p, weights, colour, (.968, .68-.6*depth)))
                rows.append(row)
            self.grid(rows, side < 0)

    def teeth(self, side, bottom):
        count = {'white': 12, 'tiger': 13, 'reef': 14, 'leopard': 22}[self.kind]
        direction = (1 if bottom else -1)
        rng = np.random.default_rng(419+side+int(bottom))
        # Space the crowns by arc length along the arcade.
        angles = np.linspace(0, 1.18, 150)
        path = np.array([self.rim(self.lip+(self.hinge-self.lip)*(1-cos(a)), bottom)[0] for a in angles])
        arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
        pitch = arc[-1]/count
        for rank in [0, 1]:
            for i in range(count):
                dist = (i+.53+.30*rank+rng.uniform(-.09, .09))*pitch
                a = np.interp(dist, arc, angles)
                t = self.lip+(self.hinge-self.lip)*(1-cos(a))
                centre, weights = self.rim(t, bottom)
                parent, teeth = (2, self.lower) if bottom else (3, self.upper)
                weights[teeth] = weights.pop(parent)
                along = unit(path[np.searchsorted(arc, dist)]-path[np.searchsorted(arc, dist)-1])
                along[1] = 0
                along = unit(along)
                inward = np.array([along[2], 0, -along[0]])
                centre += inward*(8.3+4.3*rank)
                height = {'white': 12.7, 'tiger': 8.5, 'reef': 6.4, 'leopard': 2.8}[self.kind]
                height *= (1-.48*(i/count)**2)*rng.uniform(.82, 1.12)*(1-.32*rank)
                wide = pitch*(.38 if bottom and self.kind == 'reef' else .53)
                if self.kind == 'white':
                    wide = pitch*(.34 if bottom else .61)
                if self.kind == 'tiger':
                    crown = [(-.16, 1, 0), (.22, .92, .03), (.37, .5, -.27), (.58, .36, -.05), (1, .02, .93)]
                else:
                    lean = rng.uniform(-.17, .23) + .63*(i/count)**1.7
                    crown = [(-.19, 1, 0), (.22, .94, 0), (.56, .56, lean*.31), (1, .015, lean)]
                rows = []
                for u, scale, lean in crown:
                    row = []
                    for b in np.linspace(0, 2*pi, 7):
                        p = centre + along*wide*(scale*cos(b)+lean) + inward*(wide*.42*scale*sin(b)+u*(rank*4-1.6))
                        p[1] += direction*height*u
                        p[0] *= side
                        colour = lerp(np.array([139, 96, 76]), np.array([245, 239, 220]), ramp(.07, .53, u))
                        colour = colour*(1-.41*rank)*(1-.31*(i/count)**2)
                        row.append(self.vertex(p, weights, colour))
                    rows.append(row)
                self.grid(rows, side != direction)

    def eye_socket(self, side):
        t, a, r = self.eye, self.angle, self.radius
        centre = self.surface(t, a)
        forward = unit(self.surface(t-1, a)-self.surface(t+1, a))
        normal = unit(np.cross(forward, self.surface(t, a+.01)-self.surface(t, a-.01)))
        down = np.cross(normal, forward)
        iris = {'white': [14, 16, 17], 'tiger': [60, 57, 48], 'reef': [42, 38, 27],
                'leopard': [139, 133, 96]}[self.kind]
        pupil = {'white': .99, 'tiger': .78, 'reef': .71, 'leopard': .39}[self.kind]
        rows = []
        for radius, height, colour in [(0, .272, [4, 5, 7]), (.54, .225, [6, 8, 9]),
                                       (.62, .192, iris), (.83, .115, iris),
                                       (.91, .066, [12, 14, 14]), (1, .031, [34, 36, 35]),
                                       (1.12, -.108, self.side*.55)]:
            row = []
            for b in np.linspace(0, 2*pi, 27 if self.near else 10):
                x = radius*cos(b)
                y = radius*sin(b)*(.95 if self.kind == 'white' else .87)
                if radius < .62:
                    y *= pupil
                p = centre+r*(x*forward+y*down+height*normal)
                p[0] *= side
                row.append(self.vertex(p, {1: 1}, colour, (.99 if radius < .91 else .968, .5)))
            rows.append(row)
        self.grid(rows, side > 0)

    def nostril(self, side):
        rows = []
        for v in np.linspace(-1, 1, 17 if self.near else 7):
            a = 2.26+v*(.21 if self.kind == 'tiger' else .28)
            width = (1-v*v)**.56
            flap = math.exp(-((v-.21)/.43)**2)
            centre = self.lip*.52 + 2.9*v + .91*sin(v*3.7)
            row = []
            for dx, rise, tint in [(-4, -.4, 1), (-2.2, .43, .88), (-1.18, 1.17, 1.12), (-.76, .71, .41),
                                   (.65, .27, .16), (1.54, .2, .37), (2.9, .26, .82), (4, -.45, 1)]:
                t = centre+width*(dx*(1.16-.42*v)+2.15*flap*ramp(-3.8, -1.2, dx)*ramp(.7, -.8, dx))
                p = self.surface(t, a)
                lift = rise*width*(1+.66*flap)
                f = ramp(self.lip-36, self.lip, t)*ramp(.68, 1, a/pi)
                p[0] = (p[0]+lift*sin(a))*side
                p[1] += lift*cos(a)+.18*f
                weights = blend({1: 1}, {3: 1}, f)
                colour = 255*lerp(1, tint, ramp(1, .56, v))
                row.append(self.vertex(p, weights, colour, (t/1000, .5+side*a/(2*pi))))
            rows.append(row)
        self.grid(rows, side > 0)

    def details(self):
        for side in [-1, 1]:
            self.eye_socket(side)
            self.nostril(side)
            for i in range(5):
                rows = []
                for u in np.linspace(0, 1, 19 if self.near else 6):
                    a = lerp(*gill_limits(self.kind, i), u)
                    t = gill_curve(self.gill, self.spacing, i, u)
                    row = []
                    flare = sin(pi*u)**.74
                    for dx, lift, tint in [(-9, -.8, 1), (-5, 1.3, 1), (-2, 2.1, 1.06), (-.4, 1.98, .77),
                                            (.38, .79, .37), (1.27, .58, .47), (3.7, .51, .89), (6, -.65, 1)]:
                        at = t+dx*flare
                        p = self.surface(at, a)
                        p[0] = (p[0]+lift*flare)*side
                        row.append(self.vertex(p, {4: 1}, 255*lerp(1, tint, flare), (at/1000, .5+side*a/(2*pi))))
                    rows.append(row)
                self.grid(rows, side > 0)

    def fin(self, sections, side=0, tilt=0, under=False, arm=False, tail=False):
        # Each rib runs from the rounded leading edge to a thin trailing edge.
        ribs = PchipInterpolator(np.arange(len(sections)), sections)
        rows = []
        for i in np.linspace(0, len(sections)-1, (len(sections)-1)*(3 if self.near else 1)+1):
            span, front, back, width = ribs(i)
            row = []
            for a in np.linspace(0, 2*pi, 21 if self.near else 9):
                u = .5-.5*cos(a)
                t = lerp(front, back, u)
                thick = width*sin(a)*(1.22-.85*u)
                p = np.array([thick, span, 500-t])
                weights = self.weight(t)
                colour = self.back*(1.22-.28*u+.13*sin(a)+.08*sin(t*.23+span*.086))
                if side:
                    x = side*span
                    y = tilt - (span-sections[0][0])*(.36 if arm else .45)+thick
                    if arm:
                        y += 17*ramp(130, 270, span)
                        y += ramp(0, 57, back-front)*(5*sin(pi*u)+4*cos(a)*ramp(91, 204, span))
                    p = np.array([x, y, 500-t])
                    if arm:
                        weights = blend({0: 1}, {5 if side < 0 else 6: 1}, ramp(sections[0][0], sections[1][0], span))
                    pale = ramp(.16, -.32, sin(a))
                    if self.kind in ['white', 'reef']:
                        pale *= ramp(len(sections)-1, len(sections)-2.9, i)
                    colour = lerp(colour, np.array([205, 201, 189]), pale)
                elif under:
                    colour = lerp(np.array([203, 196, 184]), self.back, ramp(0, len(sections)-1, i))
                if tail:
                    root = ramp(27, 6, abs(span))
                    colour = lerp(self.side, self.back*.83, ramp(0, 74, abs(span)))
                    colour = lerp(colour, np.array([209, 207, 199]), .53*root*ramp(4, -6, span)*ramp(881, 802, t))
                    if self.kind == 'tiger':
                        colour *= .91+.11*cos(t*.23+span*.11)
                if self.kind == 'leopard':
                    d = sin(t*.123+span*.017)**2+cos(span*.095)**2
                    colour = colour*(.93-.45*ramp(.4, .11, d))
                row.append(self.vertex(p, weights, colour))
            rows.append(row)
        self.grid(rows, side > 0 if side else sections[1][0] < sections[0][0])

    def fins(self):
        white, tiger, leopard = self.kind == 'white', self.kind == 'tiger', self.kind == 'leopard'
        if white:
            dorsal = [(81, 345, 496, 15), (94, 377, 506, 13), (111, 405, 479, 11),
                      (162, 443, 477, 6), (182, 464, 481, 3), (185, 476, 477, .1)]
            arm = [(48, 258, 375, 14), (89, 279, 394, 12), (147, 315, 411, 9),
                   (201, 365, 443, 6), (240, 410, 462, 4), (253, 436, 468, 2), (260, 462, 463, .1)]
            tail = [(-119, 998, 999, .1), (-110, 980, 998, 2), (-87, 954, 989, 4),
                    (-54, 920, 960, 8), (-16, 888, 943, 11), (6, 857, 947, 13), (26, 882, 944, 11),
                    (73, 917, 961, 8), (121, 947, 984, 5), (146, 973, 1000, 2), (153, 991, 992, .1)]
        else:
            base = 78 if tiger else 45 if leopard else 65
            start = 331 if tiger else 309 if leopard else 320
            height = 77 if leopard else 89 if tiger else 94
            dorsal = [(base-10, start-18, start+134, 14), (base+9, start+12, start+142, 13),
                      (base+23, start+33, start+118, 10), (base+height*.73, start+69, start+108, 6),
                      (base+height-4, start+91, start+111, 3), (base+height, start+105, start+106, .1)]
            arm = [(39, 214, 327, 13), (70, 239, 349, 11), (123, 276, 359, 9),
                   (170, 317, 386, 6), (213, 363, 409, 4), (226, 389, 413, 2), (230, 405, 406, .1)]
            if self.kind == 'reef':
                arm = [(x*1.11, t+(x-40)*.17, b+(x-40)*.17, w) for x, t, b, w in arm]
            if leopard:
                arm = [(x*.8, t, b, w*.84) for x, t, b, w in arm]
            tail = [(-92, 875, 876, .1), (-81, 855, 874, 2), (-51, 825, 858, 5), (-24, 799, 846, 8),
                    (-10, 778, 852, 10), (4, 748, 873, 11), (18, 783, 907, 10), (46, 842, 960, 8),
                    (52, 853, 954, 7), (58, 864, 972, 6), (87, 928, 991, 4),
                    (108, 981, 1000, 2), (112, 998, 999, .1)]
            if leopard:
                tail = [(y*(.48 if y < 0 else .78), x, b-(b-x)*.17, w) for y, x, b, w in tail]
            elif tiger:
                tail = [(y*1.13, x+10*(1000-x)/238, b+10*(1000-b)/238-(b-x)*.16, w) for y, x, b, w in tail]
            else:
                tail = [(y*1.15, x, b-(b-x)*.14, w) for y, x, b, w in tail]
        self.fin(dorsal)
        self.fin(tail, tail=True)
        for side in [-1, 1]:
            self.fin(arm, side, -41 if white else -25 if leopard else -33, arm=True)
            t = 569 if white else 508
            y = self.shape(t)[2]
            self.fin([(10, t-34, t+65, 8), (32, t, t+74, 7), (58, t+40, t+66, 4),
                      (68, t+61, t+62, .1)], side, y+12)
            if white or tiger:
                x = 744 if white else 657
                self.fin([(7, x-20, x+157, 4), (19, x, x+151, 3),
                          (27, x+58, x+133, 1.7), (29, x+93, x+94, .1)], side, 16 if white else 13)
        for sign in [-1, 1]:
            t = (709 if white else 655 if leopard else 668) + (19 if sign < 0 else 0)
            y = self.shape(t)[1 if sign > 0 else 2]
            height = (18 if white else 48 if leopard and sign > 0 else 26)*sign
            self.fin([(y-sign*13, t-18, t+49, 7), (y-sign*4, t, t+63, 5),
                      (y+.36*height, t+16, t+48, 4), (y+.81*height, t+30, t+46, 2),
                      (y+height, t+42, t+43, .1)], under=sign < 0)

    def mesh(self, accessor):
        p = np.array(self.positions)/1000
        tri = np.array(self.triangles)
        a, b, c = p[tri].transpose(1, 0, 2)
        normals = np.cross(b-a, c-a)
        valid = np.linalg.norm(normals, axis=1) > 1e-15
        tri = tri[valid]
        normals = normals[valid]
        normals /= np.linalg.norm(normals, axis=1)[:, None]
        # Share the normals across the texture seam and ring boundaries.
        _, weld = np.unique(p.round(7), axis=0, return_inverse=True)
        n = np.zeros_like(p)
        for corners in tri.T:
            np.add.at(n, weld[corners], normals)
        n = n[weld]
        n[np.linalg.norm(n, axis=1) < 1e-8] = [0, 1, 0]
        n /= np.linalg.norm(n, axis=1)[:, None]
        joints = np.zeros((len(p), 4), dtype='uint8')
        weights = np.zeros_like(joints, dtype=float)
        for i, mapping in enumerate(self.skin):
            joints[i, :len(mapping)] = list(mapping)
            weights[i, :len(mapping)] = list(mapping.values())
        assert np.allclose(weights.sum(axis=1), 1) and np.min(weights) >= 0
        joints[weights == 0] = 0
        attributes = dict(POSITION=accessor(p), NORMAL=accessor(n), TEXCOORD_0=accessor(self.uv),
                          COLOR_0=accessor(np.clip(np.array(self.colours)/255, 0, 1)**2.2, 'colour'),
                          JOINTS_0=accessor(joints, 'byte'), WEIGHTS_0=accessor(weights))
        print(self.kind, 'near' if self.near else 'far', len(p), 'vertices', len(tri), 'triangles')
        assert len(p) < 65536
        return dict(primitives=[dict(attributes=attributes, indices=accessor(tri.ravel(), 'index'), material=0)])


def build(kind):
    blob, views, accessors = bytearray(), [], []
    def view(data):
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(data)))
        blob.extend(data)
        blob.extend(bytes(-len(blob) % 4))
        return len(views)-1

    def accessor(values, form='float'):
        dtype, component = {'float': ('<f4', 5126), 'byte': ('u1', 5121), 'colour': ('u1', 5121), 'index': ('<u2', 5123)}[form]
        v = np.array(values)
        if form == 'colour':
            v = np.column_stack((np.rint(v*255), np.full(len(v), 255)))
        v = v.astype(dtype)
        assert np.isfinite(v).all()
        size = 1 if v.ndim == 1 else v.shape[1]
        name = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'}[size]
        entry = dict(bufferView=view(v.tobytes()), componentType=component, count=len(v), type=name)
        if size != 16:
            views[-1]['target'] = 34963 if form == 'index' else 34962
        if form == 'colour':
            entry['normalized'] = True
        if size == 3 and form == 'float':
            entry.update(min=v.min(axis=0).tolist(), max=v.max(axis=0).tolist())
        accessors.append(entry)
        return len(accessors)-1

    shark = Shark(kind, True)
    meshes = [shark.mesh(accessor), Shark(kind, False).mesh(accessor)]
    nodes, pivots, matrices = [], [], []
    for name, parent, x, y, t in shark.joints:
        pivot = np.array([x, y, 500-t])/1000
        translation = pivot.copy()
        if parent >= 0:
            nodes[parent].setdefault('children', []).append(len(nodes))
            translation -= pivots[parent]
        nodes.append(dict(name=name, translation=translation.tolist()))
        pivots.append(pivot)
        mat = np.eye(4)
        mat[3, :3] = -pivot
        matrices.append(mat.flatten())
    n = len(nodes)
    nodes.extend([dict(mesh=i, skin=0, name=name) for i, name in enumerate(['near', 'far'])])
    document = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=[0, n, n+1])],
                    nodes=nodes, meshes=meshes, skins=[dict(joints=list(range(n)), inverseBindMatrices=accessor(matrices))],
                    images=[dict(mimeType='image/png' if kind == 'tiger' else 'image/jpeg', bufferView=view(paint(kind)))],
                    samplers=[dict(wrapS=33071)], textures=[dict(source=0, sampler=0)],
                    materials=[dict(pbrMetallicRoughness=dict(baseColorTexture=dict(index=0), metallicFactor=0, roughnessFactor=.38))],
                    buffers=[dict(byteLength=len(blob))], bufferViews=views, accessors=accessors)
    data = json.dumps(document, separators=(',', ':')).encode()
    data += b' '*(-len(data) % 4)
    with (out / (kind+'.glb')).open('wb') as f:
        f.write(struct.pack('<4sIII4s', b'glTF', 2, 28+len(data)+len(blob), len(data), b'JSON'))
        f.write(data)
        f.write(struct.pack('<I4s', len(blob), b'BIN\0'))
        f.write(blob)


if __name__ == '__main__':
    out.mkdir(exist_ok=True)
    for species in sections:
        build(species)
