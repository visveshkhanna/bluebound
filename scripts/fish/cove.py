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

    def smooth(self):
        # Recompute the normals across welded joints.
        v, _, colors, joints, weights, f = zip(*self.parts)
        offsets = np.cumsum([0] + list(map(len, v)))
        faces = np.concatenate([a + o for a, o in zip(f, offsets)])
        used, indices = np.unique(faces, return_inverse=True)
        faces = indices.reshape(-1, 3)
        points, colors, joints, weights = [np.concatenate(a)[used] for a in (v, colors, joints, weights)]
        a, b, c = points[faces].transpose(1, 0, 2)
        normals = np.cross(b - a, c - a)
        joined = np.zeros_like(points)
        for i in range(3):
            np.add.at(joined, faces[:, i], normals)
        joined /= np.maximum(1e-12, np.linalg.norm(joined, axis=1, keepdims=True))
        assert np.allclose(np.linalg.norm(joined, axis=1), 1)
        self.parts = [(points, joined, colors, joints, weights, faces)]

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
            (-0.805, 0.103, 0.008, 0.008, 0),
            (-0.761, 0.117, 0.142, 0.131, 0),
            (-0.665, 0.15, 0.219, 0.184, 0.08),
            (-0.5, 0.179, 0.248, 0.222, 0.08),
            (-0.31, 0.19, 0.247, 0.235, 0.13),
            (-0.133, 0.218, 0.244, 0.26, 0.29),
            (0.014, 0.254, 0.24, 0.272, 0.55),
            (0.133, 0.345, 0.23, 0.254, 0.9),
            (0.203, 0.46, 0.204, 0.214, 1.16),
            (0.241, 0.573, 0.178, 0.18, 1.3),
            (0.264, 0.68, 0.157, 0.154, 1.33),
            (0.28, 0.763, 0.14, 0.141, 1.16),
            (0.312, 0.833, 0.124, 0.124, 0.69),
        ]
        H, Z = 0.864, 0.402
    elif swim:
        body = [
            (-0.812, -0.006, 0.008, 0.008, 0),
            (-0.754, -0.007, 0.064, 0.048, 0),
            (-0.659, -0.01, 0.083, 0.077, 0),
            (-0.514, -0.01, 0.108, 0.106, 0),
            (-0.339, -0.004, 0.145, 0.139, 0),
            (-0.146, 0, 0.169, 0.166, 0),
            (0.013, 0.002, 0.176, 0.178, 0),
            (0.16, 0.001, 0.169, 0.171, 0),
            (0.273, -0.003, 0.151, 0.151, 0),
            (0.351, -0.01, 0.138, 0.133, 0),
            (0.424, -0.015, 0.124, 0.122, 0),
            (0.492, -0.015, 0.115, 0.11, 0.016),
            (0.548, -0.011, 0.112, 0.108, 0.05),
        ]
        H, Z = 0.001, 0.626
    else:
        body = [
            (-0.79, 0.063, 0.01, 0.01, 0),
            (-0.718, 0.087, 0.109, 0.098, 0.05),
            (-0.608, 0.117, 0.162, 0.137, 0.1),
            (-0.469, 0.145, 0.199, 0.171, 0.14),
            (-0.31, 0.164, 0.229, 0.192, 0.1),
            (-0.14, 0.179, 0.24, 0.207, 0.08),
            (0.036, 0.181, 0.241, 0.206, 0),
            (0.186, 0.159, 0.211, 0.187, -0.09),
            (0.296, 0.136, 0.181, 0.159, -0.13),
            (0.37, 0.121, 0.164, 0.14, -0.14),
            (0.435, 0.112, 0.149, 0.132, -0.08),
            (0.499, 0.095, 0.134, 0.12, 0),
            (0.552, 0.089, 0.126, 0.117, 0.02),
        ]
        H, Z = 0.082, 0.633
    body += [
        (Z - 0.038, H - 0.005, 0.12, 0.116, 0.31 if sit else 0.04),
        (Z + 0.005, H + 0.005, 0.117, 0.116, 0.08 if sit else 0),
        (Z + 0.045, H + 0.008, 0.108, 0.108, 0),
        (Z + 0.072, H + 0.009, 0.097, 0.095, 0),
        (Z + 0.094, H + 0.008, 0.083, 0.078, 0),
        (Z + 0.116, H + 0.006, 0.066, 0.056, 0),
        (Z + 0.143, H + 0.006, 0.059, 0.045, 0),
        (Z + 0.175, H + 0.007, 0.058, 0.042, 0),
        (Z + 0.196, H + 0.011, 0.05, 0.037, 0),
        (Z + 0.21, H + 0.017, 0.031, 0.026, 0),
        (Z + 0.216, H + 0.005, 0.001, 0.001, 0),
    ]
    m.joint("spine", [0, 0, -0.105])
    m.joint("hips", [0, body[3][1], -0.48], "spine")
    m.joint("neck", [0, body[8][1], body[8][0]])
    m.joint("head", [0, H - 0.04, Z - 0.062], "neck")
    m.joint("jaw", [0, H - 0.047, Z + 0.07], "head")

    def skin(v, u):
        spine = ramp((6 - u) / 2)
        hips = ramp((4 - u) / 2)
        neck = ramp((u - 7) / 3)
        head = ramp((u - 11) / 2)
        return dict(root=1 - spine - neck, spine=spine - hips, hips=hips, neck=neck - head, head=head)

    def distance(y, z):
        return ((y - H - 0.03) / 0.021) ** 2 + ((z - Z - 0.088) / 0.019) ** 2

    def relief(d):
        return -0.011 * np.exp(-d * 0.76) + 0.004 * np.exp(-(((d - 2.5) / 1.7) ** 2))

    def folds(u, s):
        return (
            ramp((u - 7) / 2)
            * ramp((14 - u) / 2)
            * ramp(0.4 - np.cos(s))
            * np.sin(7.7 * u + np.cos(s) * 2 + np.sin(3 * s) * 0.6)
        )

    def sculpt(v, u, s):
        x, y, z = v.transpose(2, 0, 1)
        if not swim:
            depth = folds(u, s) * 0.003
            x += np.sin(s) * depth
            if sit:
                z -= np.cos(s) * depth
            y[:] = np.maximum(-0.041, y - 0.058 * ramp(8 - u) * ramp(2 * -np.cos(s)))
            x += 0.019 * np.sin(1.35 * u) * ramp((10 - u) / 3) * ramp(u / 2)
        x += np.sign(x) * relief(distance(y, z))
        # The upper lip drops to the sides around the chin.
        y -= (
            ramp((u - 17) / 3)
            * ramp((23 - u) / 1.1)
            * ramp(-np.cos(s) * 2.4)
            * (0.024 * np.sin(s) ** 2 + 0.005 + 0.012 * ramp((u - 20) / 2))
        )
        x *= 1 + 0.105 * ramp((u - 18) / 2) * np.exp(-(((np.cos(s) + 0.22) / 0.49) ** 2))

    def fur(v, u, s):
        x, y, z = v.transpose(2, 0, 1)
        underside = (0.5 - 0.5 * np.cos(s)) ** 2
        tone = blend([59, 51, 46], [156, 123, 88], underside * 0.84)
        tone = blend(tone, [143, 119, 91], 0.52 * ramp((u - 7) / 5))
        tone = blend(tone, [102, 84, 65], ramp((u - 13) / 2))
        tone = blend(tone, [41, 32, 29], np.exp(-distance(y, z) * 0.21))
        tone = blend(tone, [184, 147, 103], ramp((u - 17) / 2) * (0.72 - 0.25 * np.cos(s)))
        tone = blend(tone, [45, 35, 30], ramp((u - 20) / 2.5) * ramp((y - H + 0.024) * 45))
        tone = blend(tone, [35, 26, 23], ramp((u - 17) / 3) * ramp((H - y - 0.028) * 89) * ramp(-np.cos(s) * 3))
        if not swim:
            tone *= (0.15 + 0.85 * ramp(y / 0.24) + 0.044 * folds(u, s))[..., None]
        return tone

    sides = 44
    m.tube([[0, y, z, w, h, a] for z, y, w, h, a in body], fur, skin, 93, sides, bend=sculpt)
    dark = [35, 26, 21]

    # The nose is wider across the top, with paired angled slits.
    def nose(v, u, s):
        v[..., 0] *= 1 + 0.35 * np.cos(s)

    m.tube(
        [
            [0, H + y, Z + z, w, h]
            for y, z, w, h in [
                (0.028, 0.187, 0.015, 0.017),
                (0.031, 0.201, 0.028, 0.021),
                (0.031, 0.214, 0.027, 0.021),
                (0.031, 0.221, 0.021, 0.019),
                (0.03, 0.224, 0.003, 0.003),
            ]
        ],
        [40, 32, 29],
        "head",
        11,
        20,
        bend=nose,
    )

    def jawline(v, u, s):
        v[..., 1] -= 0.014 * np.sin(s) ** 2 * ramp((u - 1) / 2) * ramp((6 - u) / 2)

    m.tube(
        [
            [0, H + y, Z + z, w, h]
            for y, z, w, h in [
                (-0.044, 0.052, 0.058, 0.045),
                (-0.052, 0.086, 0.069, 0.039),
                (-0.048, 0.123, 0.058, 0.03),
                (-0.045, 0.163, 0.048, 0.026),
                (-0.038, 0.185, 0.03, 0.018),
                (-0.035, 0.193, 0.012, 0.01),
                (-0.033, 0.196, 0.001, 0.001),
            ]
        ],
        lambda v, u, s: blend([103, 78, 59], [42, 24, 21], ramp((np.cos(s) - 0.33) * 4)),
        "jaw",
        20,
        24,
        bend=jawline,
    )
    m.oval([0, H - 0.035, Z + 0.144], [0.051, 0.009, 0.054], [53, 27, 24], "head", 14)
    m.oval([0, H - 0.028, Z + 0.141], [0.041, 0.008, 0.048], [138, 67, 69], "jaw", 12)
    face_width = PchipInterpolator([z for z, *_ in body[14:]], [[y, w, h] for _, y, w, h, _ in body[14:]])
    for side in [-1, 1]:
        if sit:
            m.tube(
                [
                    [side * x, H + y, Z + z, w, w]
                    for x, y, z, w in [
                        (0.031, -0.058, 0.165, 0.0004),
                        (0.032, -0.046, 0.169, 0.004),
                        (0.032, -0.031, 0.17, 0.006),
                    ]
                ],
                [205, 184, 142],
                "head",
                6,
                9,
                axis="y",
            )

        def slit(v, u, s):
            v[..., 0] += side * (v[..., 1] - H - 0.031) * 0.35

        m.tube(
            [
                [side * 0.012, H + 0.031, Z + z, w, h]
                for z, w, h in [
                    (0.211, 0.006, 0.014),
                    (0.221, 0.006, 0.014),
                    (0.224, 0.004, 0.012),
                    (0.225, 0.001, 0.002),
                ]
            ],
            [7, 5, 4],
            "head",
            6,
            10,
            bend=slit,
        )

        def socket(y, z):
            center, w, h = face_width(z).transpose(2, 0, 1)
            return w * np.sqrt(ramp(1 - ((y - center) / h) ** 2)) + relief(distance(y, z))

        def lid(v, u, s):
            radius = v[..., 0].copy()
            z = Z + 0.088 + radius * np.sin(s) * 0.016
            y = (
                H
                + 0.03
                + radius * np.cos(s) * (0.0145 if pose != "lie" else 0.002) * (1 - 0.27 * np.sin(s) ** 2)
                - 0.002 * np.sin(s) * radius
            )
            v[..., 0] = side * (socket(y, z) + v[..., 1])
            v[..., 1] = y
            v[..., 2] = z

        def eye(v, u, s):
            return blend([19, 12, 10], [55, 39, 28], ramp(u - 3))

        # Radial section of the cornea, eyelid and raised brow.
        m.tube(
            [
                [r, h, Z + 0.088, 0, 0]
                for r, h in [
                    (0.001, 0.013),
                    (0.58, 0.011),
                    (0.93, 0.007),
                    (1, 0.006),
                    (1.09, 0.009),
                    (1.24, 0.007),
                    (1.55, 0.002),
                    (1.75, -0.004),
                ]
            ],
            eye,
            "head",
            8,
            24,
            bend=lid,
        )
        _, normals, _, _, _, faces = m.parts[-1]
        if normals[0, 0] * side < 0:
            faces[:] = faces[:, ::-1]
        if pose != "lie":
            m.oval([side * 0.084, H + 0.036, Z + 0.093], [0.002, 0.002, 0.002], [161, 175, 179], "head", 6)
        m.tube(
            [
                [side * x, H + y, Z + z, w, h]
                for x, y, z, w, h in [
                    (0.14, -0.032, -0.082, 0.001, 0.001),
                    (0.137, -0.022, -0.069, 0.008, 0.01),
                    (0.126, -0.01, -0.05, 0.012, 0.014),
                    (0.116, -0.003, -0.025, 0.009, 0.015),
                    (0.109, 0.001, -0.015, 0.002, 0.004),
                ]
            ],
            lambda v, u, s: blend(dark, [127, 102, 78], ramp(0.4 + np.cos(s * 2))),
            "head",
            11,
            12,
        )
        muzzle = m.parts[0][0].reshape(-1, sides, 3)
        for i in range(18):
            row = 86 - 3 * (i // 6) - (i % 6) // 3
            index = side * (8 + i % 6)
            x, y, z = blend(muzzle[row, index], muzzle[row - 1, index + side], 0.45 + 0.4 * np.sin(i * 5))
            m.tube(
                [[x, y, z + dz, r, r] for dz, r in [(-0.002, 0.0001), (0, 0.0021), (0.002, 0.0001)]],
                [47, 36, 28],
                "head",
                4,
                6,
            )
            m.tube(
                [
                    [
                        x + side * d * (0.071 + 0.015 * np.sin(i)),
                        y + (0.012 + 0.012 * np.sin(i)) * d - d * d * (0.084 + 0.073 * np.cos(i * 4.3) ** 2),
                        z + d * (0.054 - 0.006 * i) - d * d * 0.029,
                        0.00103 - 0.00095 * d,
                        0.00103 - 0.00095 * d,
                    ]
                    for d in np.linspace(0, 1, 6)
                ],
                [246, 232, 201] if i % 3 else [157, 133, 101],
                "head",
                6,
                4,
                axis="x",
            )
        foreflipper(m, side, pose, sides)
        hindflipper(m, side, pose, body[1][1])
    m.smooth()
    m.save("lion-" + pose)


def foreflipper(m, side, pose, sides):
    sit, swim = pose == "sit", pose == "swim"
    arm, wrist = "arm" + str(side), "wrist" + str(side)
    # Replace an eight by eight patch of the flank. Its perimeter is the
    # shoulder ring, so even a full power stroke leaves no moving seam.
    u, b = (26, 13) if sit else (28, 14)
    x = np.arange(-4, 4)
    edge = np.column_stack([x, np.full_like(x, -4)])
    perimeter = np.concatenate([edge, edge[:, ::-1] * [-1, 1], -edge, edge[:, ::-1] * [1, -1]])
    perimeter = np.roll(perimeter, -12 if sit else -4, axis=0)
    ring = (u + perimeter[:, 0]) * sides + (side * (b + perimeter[:, 1])) % sides
    trunk, *_, tri = m.parts[0]
    cells = tri.reshape(-1, 6).min(axis=1)
    holes = (abs(cells // sides - u + 0.5) < 4) & (abs(cells % sides - (side * b) % sides + 0.5) < 4)
    m.parts[0] = (*m.parts[0][:-1], tri[np.repeat(~holes, 2)])
    if swim:
        front = [
            (0.143, -0.059, 0.159, 0.14, 0.091),
            (0.191, -0.074, 0.164, 0.119, 0.066),
            (0.257, -0.098, 0.153, 0.106, 0.046),
            (0.344, -0.112, 0.13, 0.089, 0.034),
            (0.415, -0.117, 0.099, 0.082, 0.026),
            (0.521, -0.13, 0.035, 0.073, 0.021),
            (0.612, -0.135, -0.047, 0.054, 0.014),
            (0.691, -0.143, -0.142, 0.026, 0.009),
            (0.706, -0.149, -0.18, 0.001, 0.001),
        ]
    elif sit:
        front = [
            (0.191, 0.278, 0.154, 0.13, 0.083),
            (0.219, 0.249, 0.147, 0.116, 0.067),
            (0.25, 0.157, 0.119, 0.098, 0.052),
            (0.265, 0.091, 0.107, 0.086, 0.044),
            (0.285, 0.046, 0.132, 0.08, 0.034),
            (0.332, 0.018, 0.178, 0.081, 0.025),
            (0.401, 0.009, 0.25, 0.07, 0.018),
            (0.475, 0.007, 0.34, 0.049, 0.013),
            (0.52, 0.008, 0.395, 0.003, 0.003),
        ]
    else:
        front = [
            (0.168, 0.125, 0.179, 0.127, 0.082),
            (0.222, 0.096, 0.16, 0.105, 0.063),
            (0.258, 0.072, 0.105, 0.093, 0.048),
            (0.293, 0.049, 0.034, 0.078, 0.036),
            (0.308, 0.029, -0.038, 0.072, 0.03),
            (0.309, 0.014, -0.129, 0.064, 0.02),
            (0.302, 0.016, -0.215, 0.055, 0.016),
            (0.286, 0.011, -0.304, 0.031, 0.012),
            (0.273, 0.012, -0.344, 0.002, 0.002),
        ]
    m.joint(arm, [side * front[1][0], front[1][1], front[1][2]])
    m.joint(wrist, [side * front[4][0], front[4][1], front[4][2]], arm)

    def paddle(v, u):
        a = ramp((u - 0.25) / 2.4)
        w = ramp((u - 3) / 2)
        return {"root": 1 - a, arm: a - w, wrist: w}

    def shape(v, u, s):
        if not swim:
            centre = PchipInterpolator(np.arange(len(front)), front)(u)
            w = centre[..., 3] * np.sin(s)
            h = centre[..., 4] * np.cos(s)
            if sit:
                twist = ramp((u - 2.65) / 2.7) * np.pi * 0.5
                bend = np.interp(u, range(9), [-0.32, -0.44, -0.32, 0.1, 0.72, 1.4, 1.56, 1.58, 1.6])
                v[..., 0] = side * (centre[..., 0] + np.cos(twist) * h - np.sin(twist) * w)
                reach = np.cos(twist) * w + np.sin(twist) * h
                v[..., 1] = centre[..., 1] + np.sin(bend) * reach
                v[..., 2] = centre[..., 2] + np.cos(bend) * reach
            else:
                bend = np.interp(u, range(9), [0.3, 0.6, 0.87, 1.19, 1.41, 1.53, 1.6, 1.66, 1.71])
                v[..., 0] = side * (centre[..., 0] + np.sin(bend) * w)
                v[..., 2] = centre[..., 2] + np.cos(bend) * w
        if sit:
            v[..., 2] += side * 0.052 * ramp((u - 3) / 5)
        v[:] = blend(trunk[ring], v, ramp(u / 1.75))
        v[..., 1] += 0.0017 * np.cos(np.sin(s) * 15) * ramp((u - 4) / 2)

    m.tube([[side * x, y, z, w, h] for x, y, z, w, h in front], leather, paddle, 24, 32, axis="x", bend=shape)
    *_, faces = m.parts[-1]
    offset = sum(len(part[0]) for part in m.parts[:-1])
    border = faces < 32
    faces[border] = ring[faces[border]] - offset
    # Relax both sides of the join, including the corners of the cut.
    arm_vertices = m.parts[-1][0]
    indices = np.vstack((m.parts[0][-1], faces + offset))
    patch = np.concatenate([ring, offset + np.arange(32, 160)])
    triangles = indices[np.isin(indices, patch).any(axis=1)]
    vertices = np.concatenate([part[0] for part in m.parts])
    ids = triangles.ravel()
    counts = np.bincount(ids)
    for _ in range(10):
        sums = np.zeros_like(vertices)
        np.add.at(sums, ids, vertices[np.roll(triangles, 1, axis=1).ravel()])
        vertices[patch] = blend(vertices[patch], sums[patch] / counts[patch, None], 0.46)
    trunk[ring] = vertices[ring]
    arm_vertices[:] = vertices[offset:]


def leather(v, u, s):
    return blend([74, 56, 46], [35, 29, 29], ramp(u / 4)) * (0.98 + 0.07 * np.cos(np.sin(s) * 15))[..., None]


def hindflipper(m, side, pose, y):
    foot = "foot" + str(side)
    m.joint(foot, [side * 0.055, y, -0.692], "hips")
    if pose == "sit":
        profile = [
            (0.116, 0.125, -0.63, 0.102, 0.084),
            (0.164, 0.082, -0.694, 0.082, 0.06),
            (0.224, 0.05, -0.721, 0.068, 0.038),
            (0.273, 0.032, -0.689, 0.067, 0.026),
            (0.302, 0.015, -0.611, 0.076, 0.018),
            (0.319, 0.006, -0.515, 0.082, 0.015),
            (0.326, 0.003, -0.416, 0.074, 0.011),
            (0.327, 0.003, -0.395, 0.067, 0.001),
        ]
    else:
        profile = [
            (0.038, 0.004, -0.642, 0.057, 0.06),
            (0.038, 0.001, -0.747, 0.041, 0.044),
            (0.036, -0.005, -0.807, 0.036, 0.031),
            (0.039, -0.012, -0.878, 0.039, 0.024),
            (0.044, -0.019, -0.947, 0.046, 0.02),
            (0.054, -0.025, -1.014, 0.055, 0.016),
            (0.063, -0.027, -1.085, 0.061, 0.011),
            (0.065, -0.028, -1.114, 0.053, 0.001),
        ]
        if pose == "lie":
            profile = [(x * 1.95, y + 0.049, z, w * 1.63, h) for x, y, z, w, h in profile]

    def toes(v, u, s):
        if pose == "sit":
            angle = np.interp(u, range(8), [0.36, 0.81, 1.65, 2.69, 2.96, 3.04, 3.08, 3.12])
            x, y, z, w, h = PchipInterpolator(np.arange(len(profile)), profile)(u).transpose(2, 0, 1)
            v[..., 0] = side * (x + np.sin(s) * w * np.cos(angle))
            v[..., 2] = z + np.sin(s) * w * np.sin(angle)
        v[..., 2] += (0.0065 * np.cos(np.sin(s) * 15) + 0.021 * np.sin(s) * side) * ramp((u - 4) / 3)
        v[..., 1] += 0.0022 * np.cos(np.sin(s) * 15) * ramp((u - 3) / 2)

    m.tube([[side * x, y, z, w, h] for x, y, z, w, h in profile], leather, foot, 17, 28, bend=toes)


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
