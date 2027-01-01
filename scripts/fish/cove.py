# /// script
# dependencies = ["numpy", "scipy"]
# ///
"""Build the original, skinned Cove models. Run with uv from the project root."""

import json
import struct
from pathlib import Path
import numpy as np
from scipy.interpolate import PchipInterpolator


def blend(a, b, t):
    return np.asarray(a) + (np.asarray(b) - a) * np.asarray(t)[..., None]


def ramp(x):
    return np.clip(x, 0, 1)


class Model:
    def __init__(self):
        self.parts = []
        self.joints = {}
        self.joint("root", [0, 0, 0], None)

    def joint(self, name, pivot, parent="root"):
        self.joints[name] = (np.array(pivot), parent)

    def tube(self, profile, paint, skin="root", steps=24, sides=16, axis="z", bend=None):
        # Each section gives the centre, two radii, and an optional tilt.
        u = np.linspace(0, len(profile) - 1, steps)[:, None]
        s = np.linspace(0, 2 * np.pi, sides, endpoint=False)[None, :]
        p = PchipInterpolator(np.arange(len(profile)), profile)(u)
        x, y, z, w, h = p[..., :5].transpose(2, 0, 1)
        a, b = w * np.sin(s), h * np.cos(s)
        if axis == "z":
            angle = p[..., 5] if p.shape[2] == 6 else 0
            rings = np.stack([x + a, y + b * np.cos(angle), z - b * np.sin(angle)], -1)
        elif axis == "x":
            rings = np.stack([x + a * 0, y + b, z + a], -1)
        else:
            rings = np.stack([x + a, y + b * 0, z + b], -1)
        if bend:
            bend(rings, u, s)
        colour = paint(rings, u, s) if callable(paint) else paint
        weights = skin(rings, u) if callable(skin) else {skin: 1}
        idx = np.arange(steps * sides).reshape(steps, sides)
        left = idx[:-1]
        right = np.roll(left, -1, axis=1)
        f = np.stack([left, left + sides, right, right, left + sides, right + sides], -1).reshape(-1, 3)
        v = rings.reshape(-1, 3)

        def normals(f):
            a, b, c = v[f].transpose(1, 0, 2)
            return np.cross(b - a, c - a)

        if (normals(f) * (rings - p[..., :3]).reshape(-1, 3)[f[:, 0]]).sum() < 0:
            f = f[:, ::-1]
        n = np.zeros_like(v)
        face = normals(f)
        for i in range(3):
            np.add.at(n, f[:, i], face)
        n /= np.maximum(1e-12, np.linalg.norm(n, axis=1, keepdims=True))
        joints = np.zeros((steps, sides, 4), np.uint8)
        values = np.zeros_like(joints, float)
        for name, weight in weights.items():
            for k in range(4):
                free = (values[..., k] == 0) & (np.asarray(weight) > 0)
                joints[..., k][free] = list(self.joints).index(name)
                values[..., k][free] = np.broadcast_to(weight, free.shape)[free]
                weight = np.where(free, 0, weight)
        rgb = np.broadcast_to(colour, rings.shape).reshape(-1, 3)
        self.parts.append((v, n, np.clip(rgb / 255, 0, 1) ** 2.2, joints.reshape(-1, 4), values.reshape(-1, 4), f))

    def oval(self, centre, radius, paint, skin="root", sides=12):
        x, y, z = centre
        w, h, l = radius
        self.tube(
            [[x, y, z + l * np.sin(t), w * np.cos(t), h * np.cos(t)] for t in np.linspace(-1.568, 1.568, 9)],
            paint,
            skin,
            9,
            sides,
        )

    def save(self, name, distant=None):
        data = bytearray()
        views, accessors, nodes, bones, matrices = [], [], [], [], []

        def add(a, kind, dtype="<f4"):
            a = np.asarray(a, dtype=dtype)
            views.append(dict(buffer=0, byteOffset=len(data), byteLength=a.nbytes))
            data.extend(a.tobytes())
            data.extend(bytes(-len(data) % 4))
            entry = dict(
                bufferView=len(views) - 1,
                componentType={"<f4": 5126, "u1": 5121, "<u2": 5123}[dtype],
                count=len(a),
                type=kind,
            )
            if kind == "VEC3" and len(accessors) % 6 == 0:
                entry.update(min=a.min(0).tolist(), max=a.max(0).tolist())
            accessors.append(entry)
            return len(accessors) - 1

        for key, (pos, parent) in self.joints.items():
            i = len(nodes)
            bones.append(i)
            inv = np.eye(4)
            inv[3, :3] = -pos
            matrices.append(inv)
            if parent:
                nodes[list(self.joints).index(parent)].setdefault("children", []).append(i)
                pos = pos - self.joints[parent][0]
            nodes.append(dict(name=key, translation=pos.tolist()))
        meshes = []
        for model in [self, distant] if distant else [self]:
            nodes.append(dict(mesh=len(meshes), skin=0))
            v, n, c, j, w, f = zip(*model.parts)
            offsets = np.cumsum([0] + list(map(len, v)))
            ind = np.concatenate([a + o for a, o in zip(f, offsets)]).flatten()
            assert max(ind) < 65536 and np.allclose(np.concatenate(w).sum(1), 1)
            attrs = dict(
                POSITION=add(np.concatenate(v), "VEC3"),
                NORMAL=add(np.concatenate(n), "VEC3"),
                COLOR_0=add(np.concatenate(c), "VEC3"),
                JOINTS_0=add(np.concatenate(j), "VEC4", "u1"),
                WEIGHTS_0=add(np.concatenate(w), "VEC4"),
            )
            primitive = dict(attributes=attrs, indices=add(ind, "SCALAR", "<u2"))
            meshes.append(dict(primitives=[primitive]))
        skin = dict(joints=bones, inverseBindMatrices=add(matrices, "MAT4"))
        doc = dict(
            asset={"version": "2.0"},
            scene=0,
            scenes=[dict(nodes=[0, *range(len(bones), len(nodes))])],
            nodes=nodes,
            skins=[skin],
            meshes=meshes,
            buffers=[dict(byteLength=len(data))],
            accessors=accessors,
            bufferViews=views,
        )
        h = json.dumps(doc, separators=(",", ":")).encode()
        h += b" " * (-len(h) % 4)
        path = Path("public/life") / (name + ".glb")
        path.write_bytes(
            struct.pack("<4sIII4s", b"glTF", 2, len(h) + len(data) + 28, len(h), b"JSON")
            + h
            + struct.pack("<I4s", len(data), b"BIN\0")
            + data
        )
        print(path, len(data), len(ind) // 3)


def lion(pose):
    m = Model()
    sit, swim = pose == "sit", pose == "swim"
    # Sections run along the spine from the pelvis to the end of the muzzle.
    if sit:
        body = [
            (-0.78, 0.064, 0.01, 0.01, 0),
            (-0.70, 0.087, 0.117, 0.095, 0),
            (-0.57, 0.12, 0.177, 0.135, 0.05),
            (-0.4, 0.17, 0.226, 0.187, 0.12),
            (-0.21, 0.206, 0.235, 0.22, 0.21),
            (-0.05, 0.24, 0.243, 0.245, 0.38),
            (0.08, 0.314, 0.24, 0.255, 0.72),
            (0.166, 0.43, 0.221, 0.231, 1.07),
            (0.211, 0.548, 0.19, 0.187, 1.19),
            (0.247, 0.646, 0.154, 0.152, 1.19),
            (0.281, 0.736, 0.135, 0.131, 1.12),
            (0.324, 0.803, 0.133, 0.126, 0.86),
        ]
        H, Z = 0.867, 0.408
    elif swim:
        body = [
            (-0.76, 0, 0.01, 0.01, 0),
            (-0.7, 0, 0.097, 0.076, 0),
            (-0.59, 0, 0.14, 0.12, 0),
            (-0.43, 0, 0.176, 0.156, 0),
            (-0.25, 0, 0.204, 0.19, 0),
            (-0.05, 0, 0.215, 0.212, 0),
            (0.09, 0, 0.209, 0.213, 0),
            (0.21, 0, 0.193, 0.189, 0),
            (0.32, 0, 0.163, 0.157, 0),
            (0.425, 0, 0.134, 0.129, 0),
            (0.507, 0, 0.117, 0.115, 0),
            (0.57, 0.005, 0.119, 0.116, 0.04),
        ]
        H, Z = 0.012, 0.681
    else:
        body = [
            (-0.75, 0.065, 0.01, 0.01, 0),
            (-0.69, 0.08, 0.1, 0.089, 0),
            (-0.6, 0.103, 0.143, 0.116, 0.06),
            (-0.43, 0.148, 0.2, 0.16, 0.13),
            (-0.25, 0.172, 0.225, 0.183, 0.09),
            (-0.04, 0.192, 0.237, 0.206, 0.08),
            (0.11, 0.195, 0.225, 0.21, 0.02),
            (0.23, 0.184, 0.195, 0.191, -0.04),
            (0.32, 0.171, 0.163, 0.166, -0.1),
            (0.398, 0.15, 0.145, 0.149, -0.12),
            (0.477, 0.128, 0.125, 0.125, -0.13),
            (0.558, 0.126, 0.129, 0.124, 0.01),
        ]
        H, Z = 0.139, 0.659
    body += [
        (Z - 0.037, H - 0.012, 0.13, 0.129, 0.39 if sit else 0.05),
        (Z + 0.015, H + 0.004, 0.129, 0.128, 0.1),
        (Z + 0.068, H + 0.006, 0.118, 0.112, 0),
        (Z + 0.111, H, 0.101, 0.089, 0),
        (Z + 0.149, H - 0.013, 0.085, 0.066, 0),
        (Z + 0.191, H - 0.012, 0.076, 0.055, 0),
        (Z + 0.22, H - 0.006, 0.057, 0.043, 0),
        (Z + 0.236, H + 0.003, 0.015, 0.014, 0),
    ]
    m.joint("hips", [0, body[4][1], -0.24])
    m.joint("neck", [0, body[7][1], body[7][0]])
    m.joint("head", [0, H - 0.035, Z - 0.039], "neck")
    m.joint("jaw", [0, H - 0.054, Z + 0.073], "head")

    def skin(v, u):
        hips = ramp((5 - u) / 3)
        neck = ramp((u - 6) / 3)
        head = ramp((u - 10) / 2)
        return dict(root=1 - hips - neck, hips=hips, neck=neck - head, head=head)

    def fur(v, u, s):
        under = (0.5 - 0.5 * np.cos(s)) ** 1.8
        tone = blend([61, 48, 39], [131, 103, 76], under)
        tone = blend(tone, [122, 95, 70], 0.37 * ramp((u - 7) / 5))
        tone = blend(tone, [140, 113, 86], ramp((u - 14) / 3) * (0.84 - 0.23 * np.cos(s)))
        tone = blend(
            tone, [61, 42, 32], ramp((u - 12) / 2) * ramp((16 - u) / 2) * np.exp(-(((np.cos(s) - 0.26) / 0.3) ** 2))
        )
        if not swim:
            tone *= (0.58 + 0.42 * ramp(v[..., 1] / 0.15))[..., None]
        return (
            tone * (1 + 0.055 * np.sin(17 * u + np.cos(s) * 6) * ramp((u - 7) / 3) * ramp((14 - u) / 3))[..., None]
        )

    def flatten(v, u, s):
        if not swim:
            belly = ramp((10 - u) / 4) * ramp(u / 3)
            v[..., 1] = np.maximum(-0.016, v[..., 1] - 0.054 * belly * ramp(-np.cos(s) * 2))

    m.tube([[0, y, z, w, h, a] for z, y, w, h, a in body], fur, skin, 86, 44, bend=flatten)
    black = [32, 24, 19]
    m.oval([0, H - 0.059, Z + 0.143], [0.078, 0.014, 0.078], [50, 25, 25], "head")
    m.oval([0, H - 0.071, Z + 0.137], [0.071, 0.029, 0.083], [123, 95, 71], "jaw")
    m.oval([0, H - 0.056, Z + 0.148], [0.067, 0.016, 0.073], [68, 31, 31], "jaw")
    m.oval([0, H + 0.012, Z + 0.229], [0.049, 0.025, 0.021], black, "head")
    for side in [-1, 1]:

        def face(x, y, z, w, h, l, colour):
            m.oval([x * side, H + y, Z + z], [w, h, l], colour, "head")

        face(0.021, 0.019, 0.246, 0.009, 0.015, 0.005, [7, 5, 4])
        face(0.039, -0.019, 0.188, 0.041, 0.041, 0.047, [136, 108, 79])
        face(0.1, 0.025, 0.088, 0.025, 0.024, 0.034, [68, 49, 35])
        face(0.104, 0.023, 0.094, 0.018, 0.015, 0.02, [14, 11, 9])
        face(0.116, 0.032, 0.106, 0.003, 0.003, 0.003, [226, 231, 220])
        face(0.123, -0.025, -0.046, 0.012, 0.015, 0.029, [70, 52, 40])
        face(0.134, -0.024, -0.044, 0.004, 0.009, 0.021, black)
        for i in range(12):
            x = 0.059 + 0.008 * np.sin(i)
            y = -0.039 + 0.01 * (i % 5)
            z = 0.215 - 0.012 * (i // 4)
            face(x, y, z, 0.003, 0.003, 0.003, [72, 56, 42])
            m.tube(
                [
                    [
                        side * (x + d * (0.067 + 0.014 * np.sin(i))),
                        H + y - d * d * (0.058 + 0.036 * np.cos(i * 4)),
                        Z + z + d * (0.053 - 0.009 * i),
                        0.00155 - 0.00136 * d,
                        0.00155 - 0.00136 * d,
                    ]
                    for d in np.linspace(0, 1, 6)
                ],
                [202, 185, 152],
                "head",
                6,
                4,
                axis="x",
            )
        arm, wrist, foot = (x + str(side) for x in ("arm", "wrist", "foot"))
        if swim:
            front = [
                (0.135, -0.055, 0.19, 0.151, 0.055),
                (0.21, -0.072, 0.166, 0.128, 0.055),
                (0.32, -0.092, 0.134, 0.099, 0.038),
                (0.43, -0.104, 0.101, 0.081, 0.026),
                (0.56, -0.109, 0.039, 0.067, 0.019),
                (0.668, -0.116, -0.041, 0.047, 0.011),
                (0.722, -0.124, -0.102, 0.003, 0.003),
            ]
        elif sit:
            front = [
                (0.146, 0.378, 0.153, 0.15, 0.087),
                (0.207, 0.316, 0.126, 0.126, 0.081),
                (0.237, 0.192, 0.063, 0.092, 0.056),
                (0.27, 0.079, 0.029, 0.075, 0.039),
                (0.305, 0.03, 0.102, 0.067, 0.027),
                (0.334, 0.015, 0.217, 0.05, 0.019),
                (0.36, 0.01, 0.312, 0.003, 0.003),
            ]
        else:
            front = [
                (0.144, 0.178, 0.206, 0.115, 0.061),
                (0.211, 0.124, 0.164, 0.1, 0.057),
                (0.268, 0.082, 0.089, 0.088, 0.049),
                (0.311, 0.055, -0.017, 0.076, 0.034),
                (0.319, 0.033, -0.151, 0.063, 0.025),
                (0.321, 0.02, -0.262, 0.04, 0.014),
                (0.313, 0.012, -0.348, 0.002, 0.002),
            ]
        m.joint(arm, [side * front[0][0], front[0][1], front[0][2]])
        m.joint(wrist, [side * front[3][0], front[3][1], front[3][2]], arm)

        def paddle(v, u):
            w = ramp((u - 2.3) / 1.6)
            return {arm: 1 - w, wrist: w}

        def leather(v, u, s):
            return blend([94, 68, 49], [42, 35, 32], ramp(u / 4)) * (0.96 + 0.06 * np.cos(s * 12))[..., None]

        def shape(v, u, s):
            if swim:
                return
            # Keep sections normal to the arm as it turns at the wrist.
            centre = PchipInterpolator(np.arange(len(front)), front)(u)
            w = centre[..., 3] * np.sin(s)
            h = centre[..., 4] * np.cos(s)
            if sit:
                twist = ramp((u - 1.7) / 1.65) * np.pi * 0.5
                bend = np.interp(u, range(7), [-0.25, -0.38, -0.34, 0.23, 1.3, 1.53, 1.56])
                v[..., 0] = side * (centre[..., 0] + np.cos(twist) * h - np.sin(twist) * w)
                reach = np.cos(twist) * w + np.sin(twist) * h
                v[..., 1] = centre[..., 1] + np.sin(bend) * reach
                v[..., 2] = centre[..., 2] + np.cos(bend) * reach
            else:
                bend = np.interp(u, range(7), [0.25, 0.69, 1.04, 1.38, 1.51, 1.6, 1.62])
                v[..., 0] = side * (centre[..., 0] + np.sin(bend) * w)
                v[..., 2] = centre[..., 2] + np.cos(bend) * w

        m.tube([[side * x, y, z, w, h] for x, y, z, w, h in front], leather, paddle, 28, 24, axis="x", bend=shape)
        m.joint(foot, [side * 0.06, body[1][1], -0.651], "hips")

        def toes(v, u, s):
            v[..., 2] += 0.017 * np.cos(np.sin(s) * 15) * ramp((u - 3) / 2)

        m.tube(
            [
                [side * x, y if not swim else y - 0.063, z, w, h]
                for z, x, y, w, h in [
                    (-0.597, 0.078, 0.106, 0.088, 0.063),
                    (-0.699, 0.09, 0.073, 0.065, 0.054),
                    (-0.774, 0.101, 0.047, 0.054, 0.033),
                    (-0.87, 0.131, 0.032, 0.078, 0.024),
                    (-0.968, 0.152, 0.026, 0.087, 0.017),
                    (-1.045, 0.169, 0.023, 0.085, 0.012),
                    (-1.071, 0.174, 0.023, 0.072, 0.001),
                ]
            ],
            leather,
            foot,
            19,
            32,
            bend=toes,
        )
    m.save("lion-" + pose)


for pose in ("sit", "lie", "swim"):
    lion(pose)


def shark(far=False):
    m = Model()
    spine = ["root"]
    for i in range(1, 9):
        name = "tail" + str(i)
        m.joint(name, [0, 0, 0.24 - 0.088 * i], spine[-1])
        spine.append(name)

    def skin(v, u):
        along = np.clip((0.24 - v[..., 2]) / 0.088, 0, 8)
        return {key: ramp(1 - abs(along - i)) for i, key in enumerate(spine)}

    def pattern(v, u, s):
        x, y, z = v.transpose(2, 0, 1)
        along = 0.4 - z
        top = np.cos(s)
        d = along + 0.003 * np.sin(380 * x) + 0.002 * np.sin(420 * along)
        base = blend([214, 210, 189], [137, 139, 128], ramp(2 * top + 1.3))
        dark = np.zeros_like(x)
        for i, at in enumerate([0.092, 0.182, 0.275, 0.364, 0.468, 0.564, 0.65, 0.724, 0.791, 0.856, 0.921]):
            shape = ((d - at + 0.008 * np.sin(i + top * 4)) / (0.029 - 0.010 * at)) ** 2
            deep = 0.36 + 0.17 * np.sin(i * 3.4)
            dark = np.maximum(dark, ramp(4 * (1 - shape - (1 - top) / (1 - deep))))
            for row in range(2):
                height = 0.07 + 0.32 * row + 0.13 * np.sin(i * 5.7 + row * 3)
                dot = ((d - at - 0.034 * row + 0.009 * np.cos(i + 3 * row)) / (0.014 - 0.005 * at)) ** 2
                dark = np.maximum(dark, ramp(4 * (1 - dot - ((top - height) / (0.19 + 0.045 * np.cos(i))) ** 2)))
        return blend(base, [45, 43, 40], dark)

    profile = [
        (0, 0.001, 0.001, -0.013),
        (0.012, 0.026, 0.011, -0.011),
        (0.045, 0.049, 0.024, -0.005),
        (0.085, 0.056, 0.036, 0),
        (0.16, 0.061, 0.052, 0),
        (0.228, 0.064, 0.065, 0),
        (0.32, 0.06, 0.065, 0),
        (0.425, 0.052, 0.054, 0),
        (0.51, 0.042, 0.048, 0),
        (0.6, 0.033, 0.036, 0),
        (0.69, 0.023, 0.027, 0),
        (0.763, 0.015, 0.02, 0),
        (0.81, 0.015, 0.022, 0.007),
        (0.884, 0.009, 0.023, 0.041),
        (0.965, 0.005, 0.015, 0.09),
        (1, 0.001, 0.001, 0.11),
    ]
    m.tube([[0, y, 0.4 - d, w, h] for d, w, h, y in profile], pattern, skin, 65 if far else 193, 12 if far else 52)

    def fin(points, shade, side=0):
        def paint(v, u, s):
            return blend(shade, [105, 102, 95], ramp((u - 2) * 0.28))

        if side:
            sections = [[side * x, y, 0.4 - z, w, h] for x, y, z, w, h in points]
        else:
            sections = [[0, y, 0.4 - z, w, h] for y, z, w, h in points]
        m.tube(sections, paint, skin, 7 if far else 19, 6 if far else 14, axis="x" if side else "y")

    grey = [122, 123, 112]
    fin(
        [
            (0.047, 0.366, 0.016, 0.073),
            (0.069, 0.367, 0.012, 0.058),
            (0.103, 0.373, 0.009, 0.03),
            (0.135, 0.396, 0.004, 0.014),
            (0.148, 0.411, 0.001, 0.001),
        ],
        grey,
    )
    fin(
        [
            (0.018, 0.665, 0.011, 0.046),
            (0.038, 0.661, 0.009, 0.038),
            (0.065, 0.675, 0.005, 0.02),
            (0.087, 0.695, 0.001, 0.002),
        ],
        grey,
    )
    fin([(-0.021, 0.69, 0.009, 0.039), (-0.039, 0.7, 0.006, 0.025), (-0.054, 0.729, 0.001, 0.002)], grey)
    fin(
        [
            (0.016, 0.856, 0.009, 0.066),
            (-0.009, 0.846, 0.007, 0.049),
            (-0.04, 0.839, 0.005, 0.026),
            (-0.068, 0.86, 0.001, 0.001),
        ],
        grey,
    )
    fin(
        [
            (0.027, 0.884, 0.004, 0.038),
            (0.041, 0.918, 0.006, 0.027),
            (0.071, 0.94, 0.005, 0.019),
            (0.096, 0.978, 0.001, 0.004),
        ],
        grey,
    )
    for side in [-1, 1]:
        fin(
            [
                (0.037, -0.018, 0.274, 0.071, 0.021),
                (0.074, -0.02, 0.282, 0.056, 0.012),
                (0.127, -0.027, 0.293, 0.035, 0.009),
                (0.166, -0.041, 0.322, 0.019, 0.005),
                (0.179, -0.047, 0.349, 0.001, 0.001),
            ],
            grey,
            side,
        )
        fin(
            [
                (0.026, -0.021, 0.548, 0.05, 0.013),
                (0.055, -0.029, 0.554, 0.034, 0.009),
                (0.083, -0.036, 0.589, 0.002, 0.001),
            ],
            grey,
            side,
        )
        if far:
            continue
        m.oval([side * 0.051, 0.011, 0.323], [0.008, 0.008, 0.012], [198, 177, 124])
        m.oval([side * 0.054, 0.012, 0.323], [0.006, 0.006, 0.01], [15, 15, 14])
        m.oval([side * 0.025, -0.025, 0.362], [0.006, 0.002, 0.005], [54, 50, 46])
        for i in range(5):
            m.tube(
                [
                    [
                        side * (0.061 + 0.00045 * i - 0.004 * t * t),
                        -0.006 + t * 0.021,
                        0.25 - 0.011 * i - 0.004 * t * t,
                        0.0012,
                        0.001,
                    ]
                    for t in [-1, 0, 1]
                ],
                [63, 58, 56],
                skin,
                7,
                5,
                axis="y",
            )
    return m


shark().save("leopard-shark", shark(True))
